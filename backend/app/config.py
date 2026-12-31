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
    # The real U-WIN. Turn it on only within the written permission.
    live_uwin: bool = False
    # Used only by seed.py. If empty, no demo users are created.
    demo_anm_password: str = ""
    demo_asha_password: str = ""
    # Reads vaccine cards. If empty, a made-up reading is used instead.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"  # about 5 seconds a card; 3.6 Flash took over 30
    # Groq runs the chat, and is the backup card reader when the ANM chooses it.
    # If empty, the chat understands only simple words and there is no backup.
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"  # reads photos
    groq_chat_model: str = "openai/gpt-oss-120b"  # only text

    # Google Sheets. If empty, the website says that it is not set up.
    google_client_id: str = ""
    google_client_secret: str = ""
    app_url: str = "http://localhost:8000"  # Google sends the ANM back here

    @property
    def sqlalchemy_url(self) -> str:
        """Tell SQLAlchemy to use the psycopg 3 driver.

        Neon and Docker give an address starting with postgresql://, but
        SQLAlchemy needs the driver name in it as well.
        """
        return self.database_url.replace("postgresql://", "postgresql+psycopg://", 1)


settings = Settings()
