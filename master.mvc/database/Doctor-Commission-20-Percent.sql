USE [CarePlusSystemDB];
GO

SET XACT_ABORT ON;
BEGIN TRY
    BEGIN TRANSACTION;

    IF DB_NAME() <> N'CarePlusSystemDB'
        THROW 51000, 'Wrong database. This change is only for CarePlusSystemDB.', 1;
    IF OBJECT_ID(N'dbo.CommissionRule', N'U') IS NULL
        THROW 51001, 'CommissionRule table was not found.', 1;

    UPDATE dbo.CommissionRule
       SET RatePercent = 20,
           EffectiveFrom = SYSUTCDATETIME()
     WHERE ServiceType = N'Appointment'
       AND IsActive = 1;

    IF @@ROWCOUNT = 0
        INSERT dbo.CommissionRule(ServiceType, ProviderUserID, RatePercent, EffectiveFrom, IsActive)
        VALUES (N'Appointment', NULL, 20, SYSUTCDATETIME(), 1);

    COMMIT TRANSACTION;

    SELECT ServiceType, ProviderUserID, RatePercent, EffectiveFrom
      FROM dbo.CommissionRule
     WHERE ServiceType = N'Appointment' AND IsActive = 1
     ORDER BY ProviderUserID;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
