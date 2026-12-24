-- Add durable AI request reservations and configurable PayPal AI plan metadata.
-- This migration is production database migration; additive and idempotent.
USE [CarePlusSystemDB];
IF DB_NAME() <> N'CarePlusSystemDB'
    THROW 51010, 'AI paid usage migration can only run in CarePlusSystemDB.', 1;
SET XACT_ABORT ON;
BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.[User]', N'U') IS NULL OR OBJECT_ID(N'dbo.Payment', N'U') IS NULL OR OBJECT_ID(N'dbo.AIUsage', N'U') IS NULL
        THROW 51012, 'Required User, Payment, or AIUsage table is missing in CarePlusSystemDB.', 1;

    IF OBJECT_ID(N'dbo.AIUsageRequest', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AIUsageRequest
        (
            AIUsageRequestID bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AIUsageRequest PRIMARY KEY,
            UserID int NOT NULL,
            RequestKey nvarchar(50) NOT NULL,
            Status nvarchar(20) NOT NULL CONSTRAINT DF_AIUsageRequest_Status DEFAULT (N'Processing'),
            CountsFree bit NOT NULL,
            ResponseJson nvarchar(max) NULL,
            CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_AIUsageRequest_CreatedAt DEFAULT (sysutcdatetime()),
            CompletedAt datetime2(0) NULL,
            CONSTRAINT FK_AIUsageRequest_User FOREIGN KEY (UserID) REFERENCES dbo.[User](UserID),
            CONSTRAINT CK_AIUsageRequest_Status CHECK (Status IN (N'Processing',N'Succeeded',N'Failed'))
        );
    END;

    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.AIUsageRequest') AND name=N'RequestKey' AND max_length < 100)
        ALTER TABLE dbo.AIUsageRequest ALTER COLUMN RequestKey nvarchar(50) NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AIUsageRequest') AND name=N'UQ_AIUsageRequest_User_RequestKey')
        CREATE UNIQUE INDEX UQ_AIUsageRequest_User_RequestKey ON dbo.AIUsageRequest(UserID,RequestKey);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AIUsageRequest') AND name=N'IX_AIUsageRequest_Reservations')
        CREATE INDEX IX_AIUsageRequest_Reservations ON dbo.AIUsageRequest(UserID,Status,CountsFree);

    IF COL_LENGTH(N'dbo.Payment', N'AIPlan') IS NULL
        ALTER TABLE dbo.Payment ADD AIPlan nvarchar(40) NULL;
    IF COL_LENGTH(N'dbo.Payment', N'AIPlanDurationDays') IS NULL
        ALTER TABLE dbo.Payment ADD AIPlanDurationDays int NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.AIUsage') AND name=N'UQ_AIUsage_UserID')
    BEGIN
        IF EXISTS (SELECT UserID FROM dbo.AIUsage GROUP BY UserID HAVING COUNT(*) > 1)
            THROW 51011, 'Duplicate AIUsage rows prevent enforcing one usage counter per user.', 1;
        CREATE UNIQUE INDEX UQ_AIUsage_UserID ON dbo.AIUsage(UserID);
    END;

    COMMIT TRANSACTION;
    PRINT 'AI paid usage schema is ready in CarePlusSystemDB.';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;

