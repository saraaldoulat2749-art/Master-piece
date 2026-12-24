-- Additive SQL Server schema. Apply explicitly to the intended database.
-- No existing records are changed. The application never runs this script.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.ContactMessage', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContactMessage (
        Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContactMessage PRIMARY KEY,
        SubmissionId uniqueidentifier NOT NULL,
        UserId int NULL,
        SenderName nvarchar(150) NOT NULL,
        SenderEmail nvarchar(254) NOT NULL,
        Subject nvarchar(200) NOT NULL,
        Body nvarchar(max) NOT NULL,
        Type nvarchar(20) NOT NULL,
        CreatedAt datetime2 NOT NULL,
        IsRead bit NOT NULL CONSTRAINT DF_ContactMessage_IsRead DEFAULT (0),
        ConsentToPublish bit NOT NULL CONSTRAINT DF_ContactMessage_Consent DEFAULT (0),
        PublicExcerpt nvarchar(600) NULL,
        PublishedAt datetime2 NULL,
        CONSTRAINT UQ_ContactMessage_SubmissionId UNIQUE (SubmissionId),
        CONSTRAINT CK_ContactMessage_BodyLength CHECK (DATALENGTH(Body) <= 10000),
        CONSTRAINT CK_ContactMessage_Type CHECK (Type IN (N'Inquiry',N'Complaint',N'Suggestion',N'Feedback')),
        CONSTRAINT CK_ContactMessage_Publication CHECK (PublishedAt IS NULL OR
            (Type = N'Feedback' AND ConsentToPublish = 1 AND PublicExcerpt IS NOT NULL))
    );
    CREATE INDEX IX_ContactMessage_Created ON dbo.ContactMessage(CreatedAt DESC, Id DESC);
    CREATE INDEX IX_ContactMessage_User ON dbo.ContactMessage(UserId, CreatedAt DESC);
END;
IF OBJECT_ID(N'dbo.ContactReply', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContactReply (
        Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContactReply PRIMARY KEY,
        SubmissionId uniqueidentifier NOT NULL CONSTRAINT UQ_ContactReply_SubmissionId UNIQUE,
        ContactMessageId int NOT NULL,
        AdminUserId int NOT NULL,
        Body nvarchar(max) NOT NULL,
        CreatedAt datetime2 NOT NULL,
        DeliveryStatus nvarchar(20) NOT NULL,
        LastAttemptAt datetime2 NULL,
        CONSTRAINT FK_ContactReply_Message FOREIGN KEY (ContactMessageId)
            REFERENCES dbo.ContactMessage(Id) ON DELETE CASCADE,
        CONSTRAINT CK_ContactReply_BodyLength CHECK (DATALENGTH(Body) <= 10000),
        CONSTRAINT CK_ContactReply_Status CHECK (DeliveryStatus IN (N'InApp',N'Pending',N'Sending',N'Sent',N'Failed'))
    );
    CREATE INDEX IX_ContactReply_Message ON dbo.ContactReply(ContactMessageId, Id);
END;
COMMIT;
