package com.wattwise.ml.client.dto;

import java.util.List;

public record MlPredictRequest(
        List<ReadingInput> readings
) {
}
