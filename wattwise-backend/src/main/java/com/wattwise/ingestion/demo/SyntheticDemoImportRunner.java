package com.wattwise.ingestion.demo;

import java.nio.file.Path;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Component;

import com.wattwise.ingestion.demo.SyntheticDemoImportService.DemoImportSummary;

/**
 * Disabled by default in normal production startup.
 * Enable explicitly via --app.demo-import.enabled=true to run the idempotent synthetic demo import.
 */
@Component
@ConditionalOnProperty(name = "app.demo-import.enabled", havingValue = "true")
public class SyntheticDemoImportRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SyntheticDemoImportRunner.class);

    private final SyntheticDemoImportService importService;
    private final ConfigurableApplicationContext context;
    private final String configuredDataDir;
    private final boolean exitAfterImport;

    public SyntheticDemoImportRunner(
            SyntheticDemoImportService importService,
            ConfigurableApplicationContext context,
            @Value("${app.demo-import.data-dir:}") String configuredDataDir,
            @Value("${app.demo-import.exit-after-import:true}") boolean exitAfterImport
    ) {
        this.importService = importService;
        this.context = context;
        this.configuredDataDir = configuredDataDir;
        this.exitAfterImport = exitAfterImport;
    }

    @Override
    public void run(ApplicationArguments args) {
        Path dataDir = (configuredDataDir == null || configuredDataDir.isBlank())
                ? SyntheticDemoImportService.resolveDefaultDataDir()
                : Path.of(configuredDataDir);

        log.info("Starting synthetic demo data import from {}", dataDir.toAbsolutePath().normalize());
        DemoImportSummary summary = importService.importFromDirectory(dataDir);
        log.info(
                "Synthetic demo import complete: orgsCreated={}, buildingsCreated={}, floorsCreated={}, zonesCreated={}, metersCreated={}, readingsImported={}, readingsSkipped={}, interventionsCreated={} | Totals in DB -> zones={}, meters={}, readings={}, interventions={}",
                summary.organizationsCreated(),
                summary.buildingsCreated(),
                summary.floorsCreated(),
                summary.zonesCreated(),
                summary.metersCreated(),
                summary.readingsImported(),
                summary.readingsSkipped(),
                summary.interventionsCreated(),
                summary.totalZones(),
                summary.totalMeters(),
                summary.totalReadings(),
                summary.totalInterventions()
        );

        if (exitAfterImport) {
            int exitCode = SpringApplication.exit(context, () -> 0);
            System.exit(exitCode);
        }
    }
}
