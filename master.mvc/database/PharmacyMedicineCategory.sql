USE [CarePlusSystemDB];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.PharmacyMedicine', N'Category') IS NULL
BEGIN
    ALTER TABLE dbo.PharmacyMedicine ADD Category nvarchar(80) NULL;
END;
COMMIT TRANSACTION;
GO
