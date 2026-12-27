import os
from contextlib import contextmanager
from dotenv import load_dotenv
import psycopg2
from psycopg2.pool import ThreadedConnectionPool
from psycopg2.extras import RealDictCursor

load_dotenv()

_pool = None


def _get_db_params():
    return {
        "host": os.environ.get("DB_HOST", "localhost"),
        "port": int(os.environ.get("DB_PORT", "5432")),
        "dbname": os.environ.get("DB_NAME", "re_use_hub_db"),
        "user": os.environ.get("DB_USER", "reuse_app"),
        "password": os.environ.get("DB_PASSWORD", ""),
    }


def get_pool():
    """Lazily initialize the thread-safe PostgreSQL connection pool."""
    global _pool
    if _pool is None:
        params = _get_db_params()
        _pool = ThreadedConnectionPool(minconn=1, maxconn=10, **params)
    return _pool


def get_db_connection():
    """Return a direct psycopg2 connection (kept for Student 2A compatibility)."""
    return psycopg2.connect(**_get_db_params())


@contextmanager
def get_cursor(dict_cursor=True):
    """One request = one transaction: commit on success, roll back on error."""
    pool = get_pool()
    conn = pool.getconn()
    cursor_factory = RealDictCursor if dict_cursor else None
    try:
        with conn.cursor(cursor_factory=cursor_factory) as cur:
            yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        pool.putconn(conn)
