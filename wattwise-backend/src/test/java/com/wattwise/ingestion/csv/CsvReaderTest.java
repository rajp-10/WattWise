package com.wattwise.ingestion.csv;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.wattwise.ingestion.csv.CsvReader.CsvRow;

class CsvReaderTest {

    @Test
    void parsesBomQuotedCommasAndEscapedQuotes() throws Exception {
        String csv = "\uFEFFid,name,description\n"
                + "1,\"Lab, 101\",\"Quoted \"\"text\"\" here\"\n"
                + "\n"
                + "2,Lab 102,Simple\n";

        try (CsvReader reader = CsvReader.open(
                new ByteArrayInputStream(csv.getBytes(StandardCharsets.UTF_8)),
                List.of("id", "name", "description")
        )) {
            CsvRow row1 = reader.nextRow();
            assertNotNull(row1);
            assertFalse(row1.hasParseError());
            assertEquals("1", row1.get("id"));
            assertEquals("Lab, 101", row1.get("name"));
            assertEquals("Quoted \"text\" here", row1.get("description"));

            CsvRow row2 = reader.nextRow();
            assertNotNull(row2);
            assertEquals("2", row2.get("id"));
            assertEquals("Lab 102", row2.get("name"));

            assertNull(reader.nextRow());
        }
    }

    @Test
    void throwsOnMissingRequiredHeader() {
        String csv = "id,name\n1,Lab\n";
        assertThrows(
                IllegalArgumentException.class,
                () -> CsvReader.open(
                        new ByteArrayInputStream(csv.getBytes(StandardCharsets.UTF_8)),
                        List.of("id", "name", "missing_col")
                )
        );
    }

    @Test
    void flagsColumnCountMismatchAsRowParseError() throws Exception {
        String csv = "id,name\n1,only_one,extra\n";
        try (CsvReader reader = CsvReader.open(
                new ByteArrayInputStream(csv.getBytes(StandardCharsets.UTF_8)),
                List.of("id", "name")
        )) {
            CsvRow row = reader.nextRow();
            assertNotNull(row);
            assertTrue(row.hasParseError());
        }
    }
}
