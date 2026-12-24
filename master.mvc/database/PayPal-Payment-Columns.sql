USE [CarePlusSystemDB];
GO

SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF DB_NAME() <> N'CarePlusSystemDB'
        THROW 51000, 'Wrong database. This migration is only for CarePlusSystemDB.', 1;

    IF OBJECT_ID(N'dbo.Payment', N'U') IS NULL
        THROW 51001, 'Payment table was not found.', 1;

    IF COL_LENGTH(N'dbo.Payment', N'GatewayMessageId') IS NULL
        ALTER TABLE dbo.Payment ADD GatewayMessageId nvarchar(160) NULL;

    IF COL_LENGTH(N'dbo.Payment', N'GatewayInstructionId') IS NULL
        ALTER TABLE dbo.Payment ADD GatewayInstructionId nvarchar(160) NULL;

    IF COL_LENGTH(N'dbo.Payment', N'GatewayEndToEnd') IS NULL
        ALTER TABLE dbo.Payment ADD GatewayEndToEnd nvarchar(160) NULL;

    IF COL_LENGTH(N'dbo.Payment', N'GatewayStatus') IS NULL
        ALTER TABLE dbo.Payment ADD GatewayStatus nvarchar(80) NULL;

    IF COL_LENGTH(N'dbo.Payment', N'ProviderReference') IS NULL
        ALTER TABLE dbo.Payment ADD ProviderReference nvarchar(160) NULL;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
