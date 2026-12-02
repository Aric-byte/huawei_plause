-- HuaweiPulse Agent P-01 幂等初始化迁移
-- 独立库 huaweipulse，所有对象均使用 IF NOT EXISTS，可安全重复执行。

CREATE TABLE IF NOT EXISTS pulse_source (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('RSS', 'HTML', 'FIXTURE')),
  url TEXT NOT NULL,
  default_stacks TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_fetched_at TIMESTAMPTZ,
  last_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pulse_item (
  id BIGSERIAL PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES pulse_source(id) ON DELETE CASCADE,
  external_id TEXT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  raw_excerpt TEXT NOT NULL DEFAULT '',
  content_text TEXT NOT NULL DEFAULT '',
  content_sha256 TEXT NOT NULL,
  impact_level TEXT NOT NULL DEFAULT 'INFO' CHECK (impact_level IN ('HIGH', 'MEDIUM', 'INFO')),
  tech_stacks TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ai_summary TEXT NOT NULL DEFAULT '',
  action_advice JSONB NOT NULL DEFAULT '[]'::JSONB,
  generation_mode TEXT NOT NULL DEFAULT 'LOCAL_RULE' CHECK (generation_mode IN ('MAAS', 'LOCAL_RULE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_pulse_item_content_sha256 ON pulse_item (content_sha256);
CREATE INDEX IF NOT EXISTS ix_pulse_item_source_url ON pulse_item (source_id, url);
CREATE INDEX IF NOT EXISTS ix_pulse_item_impact_created ON pulse_item (impact_level, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_pulse_item_tech_stacks ON pulse_item USING GIN (tech_stacks);

CREATE TABLE IF NOT EXISTS pulse_snapshot_diff (
  id BIGSERIAL PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES pulse_item(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  prev_sha256 TEXT NOT NULL,
  curr_sha256 TEXT NOT NULL,
  diff_summary TEXT NOT NULL DEFAULT '',
  added_lines JSONB NOT NULL DEFAULT '[]'::JSONB,
  removed_lines JSONB NOT NULL DEFAULT '[]'::JSONB,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_pulse_snapshot_diff_item ON pulse_snapshot_diff (item_id, detected_at DESC);

CREATE TABLE IF NOT EXISTS pulse_subscription (
  id BIGSERIAL PRIMARY KEY,
  subscriber_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  tech_stacks TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  min_impact_level TEXT NOT NULL DEFAULT 'INFO' CHECK (min_impact_level IN ('HIGH', 'MEDIUM', 'INFO')),
  digest_frequency TEXT NOT NULL DEFAULT 'DAILY' CHECK (digest_frequency IN ('IMMEDIATE', 'DAILY')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pulse_delivery_log (
  id BIGSERIAL PRIMARY KEY,
  subscription_id BIGINT REFERENCES pulse_subscription(id) ON DELETE SET NULL,
  item_ids JSONB NOT NULL DEFAULT '[]'::JSONB,
  dedup_key TEXT NOT NULL UNIQUE,
  delivery_mode TEXT NOT NULL DEFAULT 'DRY_RUN' CHECK (delivery_mode IN ('SMTP', 'DRY_RUN')),
  status TEXT NOT NULL DEFAULT 'DRY_RUN' CHECK (status IN ('SENT', 'DRY_RUN', 'FAILED')),
  subject TEXT NOT NULL DEFAULT '',
  html_preview TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_pulse_delivery_log_sent ON pulse_delivery_log (sent_at DESC);

-- 内置 3 个合规公开默认源（华为云官方公开页面 + 内置离线 Fixture 源）
INSERT INTO pulse_source (code, name, source_type, url, default_stacks, enabled)
VALUES
  (
    'HUAWEI_CLOUD_PRODUCT_NEWS',
    '华为云产品动态公告',
    'HTML',
    'https://www.huaweicloud.com/notice/',
    ARRAY['ECS', 'RDS']::TEXT[],
    TRUE
  ),
  (
    'HUAWEI_DEVELOPER_BLOG_RSS',
    '华为云开发者博客/RSS',
    'RSS',
    'https://developer.huaweicloud.com/',
    ARRAY['CodeArts', 'ModelArts']::TEXT[],
    TRUE
  ),
  (
    'LOCAL_FIXTURE_DEMO',
    '线下/测试内置 Fixture 源',
    'FIXTURE',
    'fixture://huawei-cloud-demo',
    ARRAY['RDS', 'ModelArts']::TEXT[],
    TRUE
  )
ON CONFLICT (code) DO NOTHING;