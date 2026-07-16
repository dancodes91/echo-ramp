-- On-ramp orders are created before routing submission, so the routing
-- provider is unknown at insert time (EchoOrder.routingProvider is nullable).
ALTER TABLE orders ALTER COLUMN routing_provider DROP NOT NULL;
ALTER TABLE orders ALTER COLUMN routing_provider DROP DEFAULT;
