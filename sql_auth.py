"""Account adapter for the supplied SQL Server CarePlusSystemDB schema."""
import hashlib
import hmac
import json
import secrets
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG = ROOT / 'api' / 'sqlserver.local.json'


def query(sql, **parameters):
    config = json.loads(CONFIG.read_text(encoding='utf-8-sig'))
    result = subprocess.run(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-File', str(ROOT / 'api' / 'sql-query.ps1')],
        input=json.dumps(dict(connection=config['connectionString'], query=sql, parameters=parameters)),
        text=True, encoding='utf-8', capture_output=True, timeout=25,
        creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError('SQL Server connection or query failed. Check the server console and api/sqlserver.local.json.')
    return json.loads(result.stdout or '[]')


def initialize():
    query('''IF OBJECT_ID(N'dbo.CarePlusWebSession', N'U') IS NULL
      CREATE TABLE dbo.CarePlusWebSession (
        TokenHash CHAR(64) PRIMARY KEY, UserID INT NOT NULL
          REFERENCES dbo.[User](UserID), ExpiresAt BIGINT NOT NULL);
      IF OBJECT_ID(N'dbo.CarePlusPasswordReset', N'U') IS NULL
      CREATE TABLE dbo.CarePlusPasswordReset (
        TokenHash CHAR(64) PRIMARY KEY, UserID INT NOT NULL
          REFERENCES dbo.[User](UserID), ExpiresAt BIGINT NOT NULL);''')


def encode_password(password):
    salt = secrets.token_bytes(16)
    value = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
    return f'scrypt$16384$8$1${salt.hex()}${value.hex()}'


def verify_password(password, encoded):
    try:
        algorithm, n, r, p, salt, value = encoded.split('$')
        if (algorithm, n, r, p) != ('scrypt', '16384', '8', '1'):
            return False
        candidate = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1)
        return hmac.compare_digest(candidate, bytes.fromhex(value))
    except (ValueError, TypeError, AttributeError):
        return False


ACCOUNT_SQL = '''SELECT u.UserID, u.FullName, u.Email, u.Phone, u.IsActive,
  u.PasswordHash, r.RoleName, d.DoctorID, n.NurseID, p.PharmacyID, p.PharmacyName, p.AddressText, p.IsOpen,
  a.Status AS ApplicationStatus, requested.RoleName AS RequestedRole
  FROM dbo.[User] u JOIN dbo.[Role] r ON r.RoleID=u.RoleID
  LEFT JOIN dbo.DoctorProfile d ON d.UserID=u.UserID
  LEFT JOIN dbo.NurseProfile n ON n.UserID=u.UserID
  LEFT JOIN dbo.Pharmacy p ON p.UserID=u.UserID
  OUTER APPLY (SELECT TOP 1 Status, RequestedRoleID
    FROM dbo.ProfessionalApplication WHERE UserID=u.UserID ORDER BY ApplicationID DESC) a
  LEFT JOIN dbo.[Role] requested ON requested.RoleID=a.RequestedRoleID
'''


def public_account(row):
    role = row['RoleName'].lower()
    requested = (row.get('RequestedRole') or '').lower()
    result = dict(id=str(row['UserID']), name=row['FullName'], email=row['Email'],
                  phone=row['Phone'] or '', role='Customer' if role == 'patient' else row['RoleName'],
                  selectedRole=requested if role == 'patient' and requested else role,
                  status='Active' if row['IsActive'] else 'Inactive',
                  approvalStatus=row.get('ApplicationStatus') or '',
                  verificationStatus=row.get('ApplicationStatus') or '')
    for source, target in [('DoctorID', 'doctorId'), ('NurseID', 'nurseId'), ('PharmacyID', 'pharmacyId')]:
        if row.get(source) is not None:
            result[target] = str(row[source])
    if row.get('PharmacyID') is not None:
        result['pharmacyProfile'] = dict(id=str(row['PharmacyID']), name=row['PharmacyName'],
            address=row['AddressText'], open=bool(row['IsOpen']), email=row['Email'], phone=row['Phone'] or '',
            status='Active', medicines=[], inventory=[])
    return result


def destination(account):
    role = account['role'].lower()
    if role == 'customer':
        selected = account['selectedRole']
        return selected + '-application' if selected in ['doctor', 'nurse', 'pharmacy'] else 'user'
    return role


def account(token_hash, now):
    rows = query(ACCOUNT_SQL + ''' JOIN dbo.CarePlusWebSession s ON s.UserID=u.UserID
      WHERE s.TokenHash=@token AND s.ExpiresAt>@now AND u.IsActive=1''', token=token_hash, now=int(now))
    return public_account(rows[0]) if rows else None


def login(email, password, token_hash, previous_hash, expires):
    rows = query(ACCOUNT_SQL + ' WHERE LOWER(u.Email)=@email', email=email)
    if not rows or not rows[0]['IsActive']:
        return dict(ok=False, error='Incorrect email or password.')
    row = rows[0]
    if row['PasswordHash'] == 'DEMO_HASH_NOT_FOR_LOGIN':
        return dict(ok=False, error='This account has no login password yet. Set one using the local account-password command.')
    if not verify_password(password, row['PasswordHash']):
        return dict(ok=False, error='Incorrect email or password.')
    query('''DELETE FROM dbo.CarePlusWebSession WHERE TokenHash=@previous;
      INSERT INTO dbo.CarePlusWebSession(TokenHash,UserID,ExpiresAt) VALUES (@token,@user,@expires)''',
          previous=previous_hash, token=token_hash, user=row['UserID'], expires=int(expires))
    user = public_account(row)
    return dict(ok=True, role=destination(user), account=user)


def logout(token_hash):
    query('DELETE FROM dbo.CarePlusWebSession WHERE TokenHash=@token', token=token_hash)


def register(data):
    rows = query('''SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      IF EXISTS (SELECT 1 FROM dbo.[User] WITH (UPDLOCK,HOLDLOCK) WHERE Email=@email)
        BEGIN ROLLBACK; SELECT 0 AS Created; END
      ELSE BEGIN
        INSERT INTO dbo.[User](RoleID,FullName,Email,PasswordHash,Phone)
          SELECT RoleID,@name,@email,@password,@phone FROM dbo.[Role] WHERE RoleName=N'Patient';
        DECLARE @user INT=CAST(SCOPE_IDENTITY() AS INT);
        IF @role<>N'patient'
          INSERT INTO dbo.ProfessionalApplication(UserID,RequestedRoleID)
            SELECT @user,RoleID FROM dbo.[Role] WHERE LOWER(RoleName)=@role;
        COMMIT; SELECT 1 AS Created;
      END''', email=data['email'], name=data['name'], phone=data['phone'], role=data['role'],
                 password=encode_password(data['password']))
    return dict(ok=True, autoLogin=False) if rows[0]['Created'] else dict(ok=False, error='An account already uses this email address.')


def set_password(email, password):
    rows = query('''UPDATE dbo.[User] SET PasswordHash=@password OUTPUT inserted.UserID
      WHERE LOWER(Email)=@email''', password=encode_password(password), email=email.strip().lower())
    return bool(rows)


def create_reset(email, token_hash, expires):
    rows = query('''SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @user INT=(SELECT UserID FROM dbo.[User] WHERE LOWER(Email)=@email AND IsActive=1);
      IF @user IS NOT NULL BEGIN
        DELETE FROM dbo.CarePlusPasswordReset WHERE UserID=@user;
        INSERT INTO dbo.CarePlusPasswordReset VALUES (@token,@user,@expires);
      END
      COMMIT; SELECT @user AS UserID;''', email=email, token=token_hash, expires=int(expires))
    return bool(rows and rows[0]['UserID'] is not None)


def complete_reset(token_hash, password, now):
    rows = query('''SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @user INT=(SELECT r.UserID FROM dbo.CarePlusPasswordReset r WITH (UPDLOCK,HOLDLOCK)
        JOIN dbo.[User] u ON u.UserID=r.UserID
        WHERE r.TokenHash=@token AND r.ExpiresAt>@now AND u.IsActive=1);
      IF @user IS NOT NULL BEGIN
        UPDATE dbo.[User] SET PasswordHash=@password WHERE UserID=@user;
        DELETE FROM dbo.CarePlusWebSession WHERE UserID=@user;
        DELETE FROM dbo.CarePlusPasswordReset WHERE UserID=@user;
      END
      COMMIT; SELECT @user AS UserID;''', token=token_hash, password=encode_password(password), now=int(now))
    return bool(rows and rows[0]['UserID'] is not None)


if __name__ == '__main__':
    import argparse
    import getpass
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['check', 'account-password'])
    parser.add_argument('--email')
    args = parser.parse_args()
    if args.action == 'check':
        print(query('SELECT r.RoleName, COUNT(*) AS Accounts FROM dbo.[User] u JOIN dbo.[Role] r ON r.RoleID=u.RoleID GROUP BY r.RoleName'))
    else:
        if not args.email:
            parser.error('--email is required')
        password = getpass.getpass('New password: ')
        if not 8 <= len(password) <= 128 or password != getpass.getpass('Confirm password: '):
            raise SystemExit('Passwords must match and contain 8–128 characters.')
        print('Password updated.' if set_password(args.email, password) else 'Account not found.')
