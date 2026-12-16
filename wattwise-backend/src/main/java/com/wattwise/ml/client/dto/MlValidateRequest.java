package com.wattwise.ml.client.dto;

import java.util.List;

public record MlValidateRequest(
        List<ReadingInput> readings
) {
}
