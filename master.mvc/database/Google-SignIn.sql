-- Apply to the application's existing database. This script is additive and repeatable.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.CarePlusExternalLogin', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CarePlusExternalLogin (
        Provider nvarchar(32) NOT NULL,
        Subject nvarchar(255) COLLATE Latin1_General_100_BIN2 NOT NULL,
        UserID int NOT NULL,
        CreatedAt datetime2 NOT NULL,
        EmailVerifiedAt datetime2 NULL,
        CONSTRAINT PK_CarePlusExternalLogin PRIMARY KEY (Provider, Subject),
        CONSTRAINT FK_CarePlusExternalLogin_User FOREIGN KEY (UserID) REFERENCES dbo.[User](UserID)
    );
    CREATE UNIQUE INDEX IX_CarePlusExternalLogin_UserID_Provider
        ON dbo.CarePlusExternalLogin(UserID, Provider);
END;
COMMIT TRANSACTION;
