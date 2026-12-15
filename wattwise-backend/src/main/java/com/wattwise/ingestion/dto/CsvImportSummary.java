package com.wattwise.ingestion.dto;

import java.util.List;

public record CsvImportSummary(
        int totalRows,
        int importedRows,
        int skippedRows,
        int rejectedRows,
        List<CsvImportError> errors
) {
    public static final int MAX_RETURNED_ERRORS = 100;
}
