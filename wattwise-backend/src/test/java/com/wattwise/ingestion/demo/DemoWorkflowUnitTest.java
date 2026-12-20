package com.wattwise.ingestion.demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;

import com.wattwise.ingestion.demo.DemoWorkflowService.DemoWorkflowSummary;
import com.wattwise.ml.MlIntegrationService;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.dto.MlAnomalyRunResponse;
import com.wattwise.ml.dto.MlPredictRunResponse;
import com.wattwise.recommendation.RecommendationService;
import com.wattwise.recommendation.dto.RecommendationGenerationResponse;
import com.wattwise.savings.SavingsService;
import com.wattwise.savings.dto.SavingsVerificationResponse;

class DemoWorkflowUnitTest {

    @Test
    void workflowRunnerIsDisabledByDefault() {
        ConditionalOnProperty annotation = DemoWorkflowRunner.class.getAnnotation(ConditionalOnProperty.class);
        assertThat(annotation).isNotNull();
        assertThat(annotation.name()).containsExactly("app.demo-workflow.enabled");
        assertThat(annotation.havingValue()).isEqualTo("true");
    }

    @Test
    @SuppressWarnings("unchecked")
    void executesFullMlRecommendationAndSavingsPipelineInOrder() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        SyntheticDemoImportService importService = mock(SyntheticDemoImportService.class);
        MlIntegrationService mlService = mock(MlIntegrationService.class);
        RecommendationService recService = mock(RecommendationService.class);
        SavingsService savingsService = mock(SavingsService.class);

        String adminId = UUID.randomUUID().toString();
        UUID verifId = UUID.randomUUID();

        when(mlService.getHealth()).thenReturn(new MlHealthResponse("ok", true, "1.0.0", "SYNTHETIC_SIMULATED_DATA", List.of("ZONE-LAB-101")));
        when(mlService.getModelInfo()).thenReturn(Map.of("model_version", "1.0.0"));
        when(importService.ensureDemoEquipmentAndSchedules()).thenReturn(16);
        when(jdbc.query(anyString(), any(ResultSetExtractor.class), eq("ORG-DEMO-EDU"))).thenReturn(adminId);

        when(mlService.runPredictions(eq(adminId), eq("BLD-ENG-01"), any()))
                .thenReturn(new MlPredictRunResponse("req-1", "1.0.0", "SYNTHETIC_SIMULATED_DATA", 4464, 4464, 0, 0, List.of()));
        when(mlService.runAnomalyDetection(eq(adminId), eq("BLD-ENG-01"), any()))
                .thenReturn(new MlAnomalyRunResponse("req-2", "1.0.0", "SYNTHETIC_SIMULATED_DATA", 4464, 4464, 0, 0, 12, 3, Map.of(), List.of()));
        when(recService.generateForBuilding(eq(adminId), eq("BLD-ENG-01"), any()))
                .thenReturn(new RecommendationGenerationResponse(12, 2, 0, 0, List.of()));
        when(savingsService.verifySavings(eq(adminId), eq("BLD-ENG-01"), any()))
                .thenReturn(new SavingsVerificationResponse(
                        verifId, "ORG-DEMO-EDU", "BLD-ENG-01", "INT-LAB101-PC-01",
                        null, null, Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-31T23:59:59Z"),
                        new BigDecimal("0.9000"), 24, new BigDecimal("0.45"),
                        new BigDecimal("8.50"), "INR",
                        1, 1, 744,
                        new BigDecimal("5000.0"), new BigDecimal("6200.0"), new BigDecimal("1200.0"), new BigDecimal("19.35"),
                        new BigDecimal("100.0"), new BigDecimal("1100.0"), new BigDecimal("1300.0"),
                        new BigDecimal("8.33"),
                        new BigDecimal("10200.00"), new BigDecimal("9350.00"), new BigDecimal("11050.00"),
                        "VERIFIED_SAVINGS", "1.0.0", "SYNTHETIC_SIMULATED_DATA",
                        "req-3", UUID.fromString(adminId), Instant.now(), List.of()
                ));

        DemoWorkflowService workflowService = new DemoWorkflowService(
                jdbc, importService, mlService, recService, savingsService
        );
        DemoWorkflowSummary summary = workflowService.executeForDemoBuilding(null, null);

        assertThat(summary.mlStatus()).isEqualTo("ok");
        assertThat(summary.mlModelVersion()).isEqualTo("1.0.0");
        assertThat(summary.equipmentSeeded()).isEqualTo(16);
        assertThat(summary.predictionsPersisted()).isEqualTo(4464);
        assertThat(summary.confirmedAnomalies()).isEqualTo(12);
        assertThat(summary.recommendationsCreated()).isEqualTo(2);
        assertThat(summary.savingsVerificationId()).isEqualTo(verifId);
        assertThat(summary.savingsKwh()).isEqualByComparingTo("1200.0");
        assertThat(summary.estimatedCostSavings()).isEqualByComparingTo("10200.00");

        verify(mlService).getHealth();
        verify(mlService).getModelInfo();
        verify(importService).ensureDemoEquipmentAndSchedules();
        verify(mlService).runPredictions(eq(adminId), eq("BLD-ENG-01"), any());
        verify(mlService).runAnomalyDetection(eq(adminId), eq("BLD-ENG-01"), any());
        verify(recService).generateForBuilding(eq(adminId), eq("BLD-ENG-01"), any());
        verify(savingsService).verifySavings(eq(adminId), eq("BLD-ENG-01"), any());
    }
}
