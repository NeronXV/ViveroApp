package com.intutec.viveroapp.feature.cashier

import com.intutec.viveroapp.feature.cashier.presentation.parseMxnCents
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MoneyInputTest {
    @Test fun `cash text maps pesos to cents without floating point`() {
        assertEquals(10_000L, "100".parseMxnCents())
        assertEquals(10_050L, "100.50".parseMxnCents())
        assertEquals(10_010L, "100.1".parseMxnCents())
        assertEquals(1L, "0.01".parseMxnCents())
        assertEquals(99_999_999_999L, "999999999.99".parseMxnCents())
        assertNull("100.001".parseMxnCents())
        assertNull("texto".parseMxnCents())
        assertNull("92233720368547759.00".parseMxnCents())
    }
}
