import { randomBytes } from 'node:crypto';
import { ApiError, positiveId } from './catalog.js';
import { consumeLoginBudget, sessionDigest, transaction } from './auth/service.js';
import { customerInput } from './customers.js';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const newToken = () => randomBytes(32).toString('base64url');
const invalid = () => new ApiError(400, 'CUSTOMER_ACCOUNT_INPUT_INVALID');

export function customerAccountInput(input, action) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  if (action === 'request') {
    if (Object.keys(input).length !== 1 || typeof input.email !== 'string') throw invalid();
    const { email } = customerInput({ email: input.email, full_name: 'Validación', phone: null, is_active: true });
    if (!email) throw invalid();
    return { email };
  }
  if (Object.keys(input).some(key => !['code', 'full_name'].includes(key))
      || typeof input.code !== 'string' || !tokenPattern.test(input.code)) throw invalid();
  const name = Object.hasOwn(input, 'full_name')
    ? customerInput({ email: null, full_name: input.full_name, phone: null, is_active: true }).full_name : null;
  return { code: input.code, name };
}

const activeSession = `
  FROM customer_account_sessions s
  JOIN customer_accounts a ON a.id = s.account_id
  LEFT JOIN customers c ON c.id = a.customer_id AND c.is_active = 1 AND c.email = a.email
  WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(6)`;

async function accountLink(connection, id, lock = false) {
  const [[row]] = await connection.execute(`SELECT c.email, c.full_name, a.id AS account_id,
    a.customer_id AS account_customer_id, linked.id AS linked_account_id
    FROM customers c LEFT JOIN customer_accounts a ON a.email = c.email
    LEFT JOIN customer_accounts linked ON linked.customer_id = c.id
    WHERE c.id = ? AND c.is_active = 1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!row) throw new ApiError(404, 'CUSTOMER_NOT_FOUND');
  const status = row.account_customer_id === id ? 'LINKED'
    : row.linked_account_id || row.account_customer_id ? 'UNAVAILABLE'
      : row.account_id ? 'PENDING' : 'NONE';
  return { schema_version: 1, customer_id: id, full_name: row.full_name, email: row.email, status };
}

export function createCustomerAccounts(db, mailer) {
  async function session(connection, token) {
    const [[row]] = await connection.execute(`SELECT a.email, c.id AS customer_id, c.full_name ${activeSession}`, [sessionDigest(token)]);
    if (!row) throw new ApiError(401, 'CUSTOMER_SESSION_INVALID');
    return row;
  }

  async function cardProfile(connection, token) {
    const row = await session(connection, token);
    if (!row.customer_id) return row;
    await connection.execute(`UPDATE customer_accounts SET card_token = ?
      WHERE customer_id = ? AND email = ? AND card_token IS NULL`,
    [randomBytes(16).toString('hex'), row.customer_id, row.email]);
    const [[account]] = await connection.execute(`SELECT a.card_token FROM customer_accounts a
      JOIN customers c ON c.id = a.customer_id AND c.is_active = 1 AND c.email = a.email
      WHERE a.customer_id = ? AND a.email = ?`, [row.customer_id, row.email]);
    return account?.card_token
      ? { ...row, card_code: `VD-C:${account.card_token}` }
      : { email: row.email, customer_id: null, full_name: null };
  }

  return {
    async request({ email }, address) {
      if (!mailer) throw new ApiError(503, 'CUSTOMER_MAIL_UNAVAILABLE');
      await consumeLoginBudget(db, `customer-account:${email}`, `customer-account:${address}`);
      const code = newToken();
      const digest = sessionDigest(code);
      await db.execute(`INSERT INTO customer_email_challenges (email, token_hash, expires_at)
        VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE))
        ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expires_at = VALUES(expires_at), consumed_at = NULL`, [email, digest]);
      await mailer({ email, code, mailKey: `customer-account-${digest.toString('hex')}` });
      return { schema_version: 1 };
    },

    async verify({ code, name }) {
      return transaction(db, async connection => {
        const [[challenge]] = await connection.execute(`SELECT id, email FROM customer_email_challenges
          WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > UTC_TIMESTAMP(6) FOR UPDATE`, [sessionDigest(code)]);
        if (!challenge) throw new ApiError(400, 'CUSTOMER_CODE_INVALID');
        const [[account]] = await connection.execute('SELECT id FROM customer_accounts WHERE email = ?', [challenge.email]);
        let accountId = account?.id;
        if (!accountId) {
          // Staff-entered email may be stale or mistyped. Existing records need staff approval.
          const [[existing]] = await connection.execute('SELECT id FROM customers WHERE email = ?', [challenge.email]);
          let customerId = null;
          if (!existing) {
            if (!name) throw new ApiError(400, 'CUSTOMER_NAME_REQUIRED');
            const [created] = await connection.execute('INSERT INTO customers (full_name, email) VALUES (?, ?)', [name, challenge.email]);
            customerId = created.insertId;
          }
          const [created] = await connection.execute('INSERT INTO customer_accounts (email, customer_id) VALUES (?, ?)', [challenge.email, customerId]);
          accountId = created.insertId;
        }
        await connection.execute('UPDATE customer_email_challenges SET consumed_at = UTC_TIMESTAMP(6) WHERE id = ?', [challenge.id]);
        const token = newToken();
        await connection.execute(`INSERT INTO customer_account_sessions (account_id, token_hash, expires_at)
          VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 30 DAY))`, [accountId, sessionDigest(token)]);
        return { schema_version: 1, token, account: await cardProfile(connection, token) };
      }, { readCommitted: true });
    },

    accountLinkStatus: (connection, id) => accountLink(connection, id),

    async approveExisting(connection, id, actorId, input) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1
          || typeof input.expected_email !== 'string' || !input.expected_email || input.expected_email.length > 254) throw invalid();
      const link = await accountLink(connection, id, true);
      if (link.email !== input.expected_email) throw new ApiError(409, 'CUSTOMER_LINK_CHANGED');
      if (link.status === 'LINKED') return { schema_version: 1, customer_id: id };
      if (link.status !== 'PENDING') throw new ApiError(409, 'CUSTOMER_LINK_UNAVAILABLE');
      const [result] = await connection.execute(`UPDATE customer_accounts a JOIN customers c ON c.email = a.email
        LEFT JOIN customer_accounts linked ON linked.customer_id = c.id
        SET a.customer_id = c.id, a.linked_by = ?
        WHERE c.id = ? AND c.email = ? AND c.is_active = 1 AND a.customer_id IS NULL AND linked.id IS NULL`,
      [actorId, id, input.expected_email]);
      if (!result.affectedRows) throw new ApiError(409, 'CUSTOMER_LINK_UNAVAILABLE');
      return { schema_version: 1, customer_id: id };
    },

    async profile(token) {
      return { schema_version: 1, account: await cardProfile(db, token) };
    },

    async logout(token) {
      await db.execute('UPDATE customer_account_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revoked_at IS NULL', [sessionDigest(token)]);
      return { schema_version: 1 };
    },

    async points(token, params) {
      if ([...params.keys()].some(key => key !== 'before') || params.getAll('before').length > 1) throw invalid();
      const before = params.has('before') ? positiveId(params.get('before')) : null;
      return transaction(db, async connection => {
        const account = await session(connection, token);
        if (!account.customer_id) throw new ApiError(403, 'CUSTOMER_LINK_REQUIRED');
        const [[balance]] = await connection.execute('SELECT COALESCE(SUM(points_delta), 0) AS points FROM customer_point_movements WHERE customer_id = ?', [account.customer_id]);
        const [rows] = await connection.execute(`SELECT id, movement_type, points_delta,
          DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS created_at
          FROM customer_point_movements WHERE customer_id = ? ${before === null ? '' : 'AND id < ?'}
          ORDER BY id DESC LIMIT 51`, before === null ? [account.customer_id] : [account.customer_id, before]);
        const items = rows.slice(0, 50).map(row => ({ ...row, points_delta: String(row.points_delta) }));
        return { schema_version: 1, points: String(balance.points), items, next_before: rows.length > 50 ? items.at(-1).id : null };
      });
    },
  };
}
