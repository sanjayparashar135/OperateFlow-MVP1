-- Build 8: allow explicitly unknown technology and request type.
ALTER TYPE "IntegrationPlatform" ADD VALUE IF NOT EXISTS 'UNKNOWN';
ALTER TYPE "FlowRequestType" ADD VALUE IF NOT EXISTS 'UNKNOWN';
