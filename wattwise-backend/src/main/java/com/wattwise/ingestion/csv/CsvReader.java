package com.wattwise.ingestion.csv;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class CsvReader implements AutoCloseable {

    private final BufferedReader reader;
    private final List<String> headers;
    private long dataRowNumber = 0;

    private CsvReader(BufferedReader reader, List<String> headers) {
        this.reader = reader;
        this.headers = headers;
    }

    public static CsvReader open(InputStream inputStream, List<String> requiredHeaders) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(inputStream, StandardCharsets.UTF_8));
        String headerLine = br.readLine();
        if (headerLine == null) {
            throw new IllegalArgumentException("CSV file is empty");
        }
        if (headerLine.startsWith("\uFEFF")) {
            headerLine = headerLine.substring(1);
        }

        List<String> headers = parseLine(headerLine, br);
        List<String> normalizedHeaders = headers.stream()
                .map(String::trim)
                .toList();

        for (String required : requiredHeaders) {
            if (!normalizedHeaders.contains(required)) {
                throw new IllegalArgumentException(
                        "Invalid CSV header: missing required column '" + required + "'"
                );
            }
        }

        return new CsvReader(br, normalizedHeaders);
    }

    public CsvRow nextRow() throws IOException {
        String line;
        while ((line = reader.readLine()) != null) {
            if (line.isBlank()) {
                continue;
            }
            dataRowNumber++;
            List<String> values = parseLine(line, reader);
            if (values.size() != headers.size()) {
                return new CsvRow(
                        dataRowNumber,
                        Map.of(),
                        "Expected " + headers.size() + " columns but found " + values.size()
                );
            }

            Map<String, String> map = new LinkedHashMap<>();
            for (int i = 0; i < headers.size(); i++) {
                map.put(headers.get(i), values.get(i).trim());
            }
            return new CsvRow(dataRowNumber, map, null);
        }
        return null;
    }

    @Override
    public void close() throws IOException {
        reader.close();
    }

    private static List<String> parseLine(String firstLine, BufferedReader br) throws IOException {
        List<String> fields = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        String line = firstLine;
        boolean inQuotes = false;

        while (true) {
            for (int i = 0; i < line.length(); i++) {
                char c = line.charAt(i);
                if (inQuotes) {
                    if (c == '"') {
                        if (i + 1 < line.length() && line.charAt(i + 1) == '"') {
                            current.append('"');
                            i++;
                        } else {
                            inQuotes = false;
                        }
                    } else {
                        current.append(c);
                    }
                } else {
                    if (c == '"') {
                        inQuotes = true;
                    } else if (c == ',') {
                        fields.add(current.toString());
                        current.setLength(0);
                    } else {
                        current.append(c);
                    }
                }
            }

            if (!inQuotes) {
                fields.add(current.toString());
                return fields;
            }

            String nextLine = br.readLine();
            if (nextLine == null) {
                throw new IllegalArgumentException("Malformed CSV: unterminated quoted field");
            }
            current.append('\n');
            line = nextLine;
        }
    }

    public record CsvRow(long rowNumber, Map<String, String> values, String parseError) {
        public boolean hasParseError() {
            return parseError != null;
        }

        public String get(String column) {
            return values.get(column);
        }
    }
}
