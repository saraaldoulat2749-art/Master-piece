USE [CarePlusSystemDB_Test];
GO

SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF DB_NAME() <> N'CarePlusSystemDB_Test'
        THROW 51000, 'Wrong database.', 1;

    IF OBJECT_ID(N'dbo.Payment', N'U') IS NULL
        THROW 51001, 'Payment table was not found.', 1;

    IF COL_LENGTH('dbo.Payment', 'StripeCheckoutSessionId') IS NULL
        ALTER TABLE dbo.Payment
        ADD StripeCheckoutSessionId NVARCHAR(255) NULL;

    IF COL_LENGTH('dbo.Payment', 'StripePaymentIntentId') IS NULL
        ALTER TABLE dbo.Payment
        ADD StripePaymentIntentId NVARCHAR(255) NULL;

    IF COL_LENGTH('dbo.Payment', 'StripeEventId') IS NULL
        ALTER TABLE dbo.Payment
        ADD StripeEventId NVARCHAR(255) NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID('dbo.Payment')
        AND name = 'UX_Payment_StripeCheckoutSessionId'
    )
        EXEC(N'CREATE UNIQUE INDEX UX_Payment_StripeCheckoutSessionId
        ON dbo.Payment(StripeCheckoutSessionId)
        WHERE StripeCheckoutSessionId IS NOT NULL');

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID('dbo.Payment')
        AND name = 'UX_Payment_StripeEventId'
    )
        EXEC(N'CREATE UNIQUE INDEX UX_Payment_StripeEventId
        ON dbo.Payment(StripeEventId)
        WHERE StripeEventId IS NOT NULL');

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO