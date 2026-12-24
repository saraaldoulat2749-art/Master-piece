-- Run against the Nabda database before accepting new care requests.
-- Existing requests have no recoverable form details and remain unchanged.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.CareRequest', N'DetailsJson') IS NULL
    ALTER TABLE dbo.CareRequest ADD DetailsJson nvarchar(max) NULL;
COMMIT TRANSACTION;
