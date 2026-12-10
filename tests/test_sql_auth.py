import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import sql_auth


class SqlAccountsTest(unittest.TestCase):
    def test_password_hashes_and_placeholder(self):
        encoded = sql_auth.encode_password('Testing-1234')
        self.assertTrue(sql_auth.verify_password('Testing-1234', encoded))
        self.assertFalse(sql_auth.verify_password('Wrong-1234', encoded))
        self.assertFalse(sql_auth.verify_password('DEMO_HASH_NOT_FOR_LOGIN', 'DEMO_HASH_NOT_FOR_LOGIN'))

    def test_roles_from_database(self):
        for role, target in [('Admin', 'admin'), ('Doctor', 'doctor'), ('Nurse', 'nurse'), ('Pharmacy', 'pharmacy'), ('Patient', 'user')]:
            row = dict(UserID=1, FullName='Existing Account', Email='existing@example.test',
                       Phone=None, IsActive=True, RoleName=role, PasswordHash=sql_auth.encode_password('Testing-1234'))
            with self.subTest(role=role), patch.object(sql_auth, 'query', side_effect=[[row], []]) as query:
                result = sql_auth.login(row['Email'], 'Testing-1234', 'token', 'old', 100)
                self.assertTrue(result['ok'])
                self.assertEqual(result['role'], target)
                self.assertNotIn('PasswordHash', result['account'])
                self.assertEqual(query.call_count, 2)

    def test_pending_and_disabled_accounts(self):
        row = dict(UserID=1, FullName='Applicant', Email='pending@example.test', Phone='',
                   IsActive=True, RoleName='Patient', RequestedRole='Doctor', ApplicationStatus='Draft')
        self.assertEqual(sql_auth.destination(sql_auth.public_account(row)), 'doctor-application')
        with patch.object(sql_auth, 'query', return_value=[{**row, 'IsActive': False}]):
            self.assertFalse(sql_auth.login(row['Email'], 'Testing-1234', 't', 'o', 100)['ok'])


if __name__ == '__main__':
    unittest.main()
