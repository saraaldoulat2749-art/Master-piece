-- Additive schema for public notices authored by administrators.
-- Run only with approval against the intended database.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.PublicAnnouncement', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PublicAnnouncement (
        Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_PublicAnnouncement PRIMARY KEY,
        SubmissionId uniqueidentifier NOT NULL CONSTRAINT UQ_PublicAnnouncement_SubmissionId UNIQUE,
        CreatedByUserId int NOT NULL,
        TitleEn nvarchar(150) NULL,
        BodyEn nvarchar(max) NULL,
        TitleAr nvarchar(150) NULL,
        BodyAr nvarchar(max) NULL,
        CreatedAt datetime2 NOT NULL,
        UpdatedAt datetime2 NOT NULL,
        PublishedAt datetime2 NULL,
        CONSTRAINT CK_PublicAnnouncement_Language CHECK (
            (TitleEn IS NOT NULL AND BodyEn IS NOT NULL) OR (TitleAr IS NOT NULL AND BodyAr IS NOT NULL)),
        CONSTRAINT CK_PublicAnnouncement_BodyLength CHECK (
            (BodyEn IS NULL OR DATALENGTH(BodyEn) <= 10000) AND (BodyAr IS NULL OR DATALENGTH(BodyAr) <= 10000))
    );
    CREATE INDEX IX_PublicAnnouncement_Published ON dbo.PublicAnnouncement(PublishedAt DESC, Id DESC);
END;
COMMIT;
