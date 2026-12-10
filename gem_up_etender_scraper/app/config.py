from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_name: str = "GeM & UP eTender Scraper"
    database_url: str = "sqlite:///./tenders.db"
    timezone: str = "Asia/Kolkata"
    headless: bool = False
    browser_profile_dir: str = "./.browser-profile"
    request_delay_min: float = 2.0
    request_delay_max: float = 6.0
    max_retries: int = 4
    retry_base_seconds: float = 2.0
    user_agent: str = ""  # empty = real Chromium UA (bot UAs get blocked)
    gem_base_url: str = "https://bidplus.gem.gov.in"
    up_etender_base_url: str = "https://etender.up.nic.in"
    gem_keywords: str = ""
    up_keywords: str = ""
    schedule_enabled: bool = False
    schedule_hour: int = 6
    schedule_minute: int = 30
    api_key: str = ""
    block_cooldown_hours: int = 6
    search_max_retries: int = 1
    max_run_seconds: int = 1800  # hard time budget for one GeM run (default 30 min)
    gem_incremental: bool = False
    gem_use_api: bool = True  # call /all-bids-data from inside the page; click-through is only the fallback
    cors_origins: str = ""
    bind_host: str = "127.0.0.1"
    browser_channel: str = ""  # "chrome" = use installed Google Chrome
    debug_dump_dir: str = "./debug"
    captcha_wait_seconds: int = 300
    captcha_selectors: str = 'iframe[src*="captcha"],input[name*="captcha" i]'
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

settings = Settings()
