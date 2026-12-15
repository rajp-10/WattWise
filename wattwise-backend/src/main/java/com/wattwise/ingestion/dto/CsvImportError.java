package com.wattwise.ingestion.dto;

public record CsvImportError(
        long rowNumber,
        String message
) {
}
