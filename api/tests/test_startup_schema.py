import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine, event, text

from app import main
from app.config import DATABASE_URL


@unittest.skipUnless(os.getenv("SUBADDRESS_DATABASE_TESTS") == "1", "requires isolated PostgreSQL schema")
class StartupSchemaTests(unittest.TestCase):
    def setUp(self):
        self.schema = "test_startup_" + uuid4().hex
        self.admin = create_engine(DATABASE_URL)
        with self.admin.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
        self.engine = create_engine(DATABASE_URL, connect_args={"options": f"-csearch_path={self.schema}"})
        self.addCleanup(self.clean)

    def clean(self):
        self.engine.dispose()
        with self.admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        self.admin.dispose()

    def test_restart_changes_no_schema(self):
        # Schema statements lock their table even when they change nothing,
        # which can deadlock with the reconciler, so a restart must skip them.
        statements = []

        def record(conn, cursor, statement, *args):
            statements.append(" ".join(statement.split()))

        with patch.object(main, "engine", self.engine):
            main.startup()
            event.listen(self.engine, "before_cursor_execute", record)
            main.startup()
        schema_changes = [
            statement for statement in statements
            if statement.startswith(("ALTER", "CREATE INDEX", "CREATE UNIQUE INDEX", "DROP"))
        ]
        self.assertTrue(statements)
        self.assertEqual(schema_changes, [])
