package com.wattwise.ingestion.demo;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.wattwise.ml.MlIntegrationService;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.dto.MlAnomalyRunRequest;
import com.wattwise.ml.dto.MlAnomalyRunResponse;
import com.wattwise.ml.dto.MlPredictRunResponse;
import com.wattwise.ml.dto.MlRunRequest;
import com.wattwise.recommendation.RecommendationService;
import com.wattwise.recommendation.dto.RecommendationGenerateRequest;
import com.wattwise.recommendation.dto.RecommendationGenerationResponse;
import com.wattwise.savings.SavingsService;
import com.wattwise.savings.dto.SavingsVerificationResponse;
import com.wattwise.savings.dto.SavingsVerifyRequest;

/**
 * Development-only end-to-end workflow orchestrator.
 * Disabled by default; triggered explicitly via --app.demo-workflow.enabled=true.
 * Uses real FastAPI ML endpoints and existing Java persistence services idempotently.
 */
@Service
public class DemoWorkflowService {

    public static final Instant DEFAULT_WINDOW_START = Instant.parse("2026-01-01T00:00:00Z");
    public static final Instant DEFAULT_WINDOW_END = Instant.parse("2026-01-31T23:59:59Z");
    public static final String DEFAULT_INTERVENTION_ID = "INT-LAB101-PC-01";

    public record DemoWorkflowSummary(
            String mlStatus,
            String mlModelVersion,
            int equipmentSeeded,
            int predictionsPersisted,
            int predictionsSkipped,
            int anomaliesPersisted,
            int confirmedAnomalies,
            int recommendationsCreated,
            UUID savingsVerificationId,
            BigDecimal savingsKwh,
            BigDecimal estimatedCostSavings,
            String currencyCode
    ) {}

    private final JdbcTemplate jdbc;
    private final SyntheticDemoImportService demoImportService;
    private final MlIntegrationService mlIntegrationService;
    private final RecommendationService recommendationService;
    private final SavingsService savingsService;

    public DemoWorkflowService(
            JdbcTemplate jdbc,
            SyntheticDemoImportService demoImportService,
            MlIntegrationService mlIntegrationService,
            RecommendationService recommendationService,
            SavingsService savingsService
    ) {
        this.jdbc = jdbc;
        this.demoImportService = demoImportService;
        this.mlIntegrationService = mlIntegrationService;
        this.recommendationService = recommendationService;
        this.savingsService = savingsService;
    }

    public DemoWorkflowSummary executeForDemoBuilding(Instant from, Instant to) {
        Instant windowStart = from != null ? from : DEFAULT_WINDOW_START;
        Instant windowEnd = to != null ? to : DEFAULT_WINDOW_END;

        MlHealthResponse health = mlIntegrationService.getHealth();
        Map<String, Object> modelInfo = mlIntegrationService.getModelInfo();
        String modelVersion = modelInfo != null && modelInfo.get("model_version") != null
                ? String.valueOf(modelInfo.get("model_version"))
                : "unknown";

        int equipmentSeeded = demoImportService.ensureDemoEquipmentAndSchedules();

        String adminUserId = jdbc.query(
                """
                SELECT user_id::text
                FROM memberships
                WHERE org_id = ? AND role = 'ADMIN'
                ORDER BY created_at ASC
                LIMIT 1
                """,
                rs -> rs.next() ? rs.getString("user_id") : null,
                SyntheticDemoImportService.DEMO_ORG_ID
        );

        if (adminUserId == null) {
            throw new IllegalStateException(
                    "No ADMIN member found for organization " + SyntheticDemoImportService.DEMO_ORG_ID
                            + ". Add an ADMIN membership before running the demo workflow."
            );
        }

        MlPredictRunResponse predictRes = mlIntegrationService.runPredictions(
                adminUserId,
                SyntheticDemoImportService.DEMO_BUILDING_ID,
                new MlRunRequest(null, windowStart, windowEnd)
        );

        MlAnomalyRunResponse anomalyRes = mlIntegrationService.runAnomalyDetection(
                adminUserId,
                SyntheticDemoImportService.DEMO_BUILDING_ID,
                new MlAnomalyRunRequest(null, windowStart, windowEnd, null, true)
        );

        RecommendationGenerationResponse recRes = recommendationService.generateForBuilding(
                adminUserId,
                SyntheticDemoImportService.DEMO_BUILDING_ID,
                new RecommendationGenerateRequest(null, windowStart, windowEnd)
        );

        SavingsVerificationResponse savingsRes = savingsService.verifySavings(
                adminUserId,
                SyntheticDemoImportService.DEMO_BUILDING_ID,
                new SavingsVerifyRequest(
                        DEFAULT_INTERVENTION_ID,
                        null,
                        null,
                        windowStart,
                        windowEnd,
                        null,
                        null,
                        null,
                        new BigDecimal("8.50"),
                        "INR"
                )
        );

        return new DemoWorkflowSummary(
                health != null ? health.status() : "ok",
                modelVersion,
                equipmentSeeded,
                predictRes.persistedCount(),
                predictRes.skippedDuplicates(),
                anomalyRes.persistedCount(),
                anomalyRes.confirmedAnomaliesCount(),
                recRes.createdCount(),
                savingsRes.verificationId(),
                savingsRes.savingsKwh(),
                savingsRes.estimatedCostSavings(),
                savingsRes.currencyCode()
        );
    }
}
