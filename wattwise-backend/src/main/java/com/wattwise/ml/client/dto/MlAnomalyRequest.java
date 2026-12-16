package com.wattwise.ml.client.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MlAnomalyRequest(
        List<ReadingInput> readings,
        MlAnomalyOptions config,
        @JsonProperty("with_evidence") boolean withEvidence
) {
}
