"""Reads settings from environment variables or the .env file."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_FOLDER = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=PROJECT_FOLDER / ".env", extra="ignore")

    database_url: str
    # Safe by default: the login cookie is sent only over https.
    cookie_secure: bool = True
    session_hours: int = 12
    # Used only by seed.py. If empty, no demo users are created.
    demo_anm_password: str = ""
    demo_asha_password: str = ""

    @property
    def sqlalchemy_url(self) -> str:
        """Tell SQLAlchemy to use the psycopg 3 driver.

        Neon and Docker give an address starting with postgresql://, but
        SQLAlchemy needs the driver name in it as well.
        """
        return self.database_url.replace("postgresql://", "postgresql+psycopg://", 1)


settings = Settings()
