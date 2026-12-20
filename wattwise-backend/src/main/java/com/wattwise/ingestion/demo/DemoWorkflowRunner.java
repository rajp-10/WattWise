package com.wattwise.ingestion.demo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Component;

import com.wattwise.ingestion.demo.DemoWorkflowService.DemoWorkflowSummary;

/**
 * Disabled by default in normal production startup.
 * Enable explicitly via --app.demo-workflow.enabled=true to process imported readings through FastAPI ML,
 * generate recommendations, seed demo equipment/10:30-17:00 schedules, and verify savings.
 */
@Component
@ConditionalOnProperty(name = "app.demo-workflow.enabled", havingValue = "true")
public class DemoWorkflowRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoWorkflowRunner.class);

    private final DemoWorkflowService workflowService;
    private final ConfigurableApplicationContext context;
    private final boolean exitAfterRun;

    public DemoWorkflowRunner(
            DemoWorkflowService workflowService,
            ConfigurableApplicationContext context,
            @Value("${app.demo-workflow.exit-after-run:true}") boolean exitAfterRun
    ) {
        this.workflowService = workflowService;
        this.context = context;
        this.exitAfterRun = exitAfterRun;
    }

    @Override
    public void run(ApplicationArguments args) {
        log.info("Starting explicit development ML + recommendation + savings workflow for BLD-ENG-01...");
        DemoWorkflowSummary summary = workflowService.executeForDemoBuilding(null, null);
        log.info(
                "Demo workflow complete: mlStatus={}, modelVersion={}, equipmentSeeded={}, predictionsPersisted={}, predictionsSkipped={}, anomaliesPersisted={}, confirmedAnomalies={}, recommendationsCreated={}, savingsVerificationId={}, savingsKwh={} ({} {})",
                summary.mlStatus(),
                summary.mlModelVersion(),
                summary.equipmentSeeded(),
                summary.predictionsPersisted(),
                summary.predictionsSkipped(),
                summary.anomaliesPersisted(),
                summary.confirmedAnomalies(),
                summary.recommendationsCreated(),
                summary.savingsVerificationId(),
                summary.savingsKwh(),
                summary.estimatedCostSavings(),
                summary.currencyCode()
        );

        if (exitAfterRun) {
            int exitCode = SpringApplication.exit(context, () -> 0);
            System.exit(exitCode);
        }
    }
}
