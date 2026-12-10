-- Additive GPS delivery migration. No existing locations or prices are changed.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.Pharmacy', 'Latitude') IS NULL
    ALTER TABLE dbo.Pharmacy ADD Latitude decimal(9,6) NULL;
IF COL_LENGTH('dbo.Pharmacy', 'Longitude') IS NULL
    ALTER TABLE dbo.Pharmacy ADD Longitude decimal(9,6) NULL;
IF COL_LENGTH('dbo.PharmacyOrder', 'DeliveryLatitude') IS NULL
    ALTER TABLE dbo.PharmacyOrder ADD DeliveryLatitude decimal(9,6) NULL;
IF COL_LENGTH('dbo.PharmacyOrder', 'DeliveryLongitude') IS NULL
    ALTER TABLE dbo.PharmacyOrder ADD DeliveryLongitude decimal(9,6) NULL;
IF COL_LENGTH('dbo.PharmacyOrder', 'DeliveryDistanceKm') IS NULL
    ALTER TABLE dbo.PharmacyOrder ADD DeliveryDistanceKm decimal(12,6) NULL;
IF COL_LENGTH('dbo.PharmacyOrder', 'DeliveryCategory') IS NULL
    ALTER TABLE dbo.PharmacyOrder ADD DeliveryCategory nvarchar(20) NULL;
IF COL_LENGTH('dbo.PharmacyOrder', 'DeliveryFee') IS NULL
    ALTER TABLE dbo.PharmacyOrder ADD DeliveryFee decimal(10,2) NULL;

COMMIT TRANSACTION;
