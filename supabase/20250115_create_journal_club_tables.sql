-- Journal Club Feature Database Schema
-- Date: 2025-01-15

-- Presentations table (both modes: critical_appraisal and narrative_review)
CREATE TABLE jc_presentations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) NOT NULL,

  -- Mode
  mode TEXT NOT NULL CHECK (mode IN ('critical_appraisal', 'narrative_review')),

  -- For Critical Appraisal
  doi TEXT,
  article_id UUID REFERENCES jc_articles(id),

  -- For Narrative Review
  topic TEXT,
  search_years INTEGER DEFAULT 3,
  papers_found INTEGER,

  -- Pricing
  requested_slides INTEGER NOT NULL,
  accepted_slides INTEGER NOT NULL CHECK (accepted_slides <= 40),
  pay_amount DECIMAL(10,2) NOT NULL,

  -- Payment
  payment_id TEXT,
  payment_status TEXT DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  razorpay_signature TEXT,
  paid_at TIMESTAMPTZ,

  -- Generation Status
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'error')),
  progress INTEGER DEFAULT 0,
  error_message TEXT,

  -- Outputs (only available after payment)
  pptx_url TEXT,
  pptx_expiry TIMESTAMPTZ,
  pdf_url TEXT,
  pdf_expiry TIMESTAMPTZ,
  share_link TEXT,

  -- Flags
  download_started BOOLEAN DEFAULT FALSE,
  reminder_sent BOOLEAN DEFAULT FALSE,
  cleanup_done BOOLEAN DEFAULT FALSE,

  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- Constraints
  CONSTRAINT valid_mode_data CHECK (
    (mode = 'critical_appraisal' AND (doi IS NOT NULL OR article_id IS NOT NULL)) OR
    (mode = 'narrative_review' AND topic IS NOT NULL)
  )
);

-- Articles cache (for Critical Appraisal)
CREATE TABLE jc_articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doi TEXT UNIQUE,
  title TEXT NOT NULL,
  authors JSONB,
  journal TEXT,
  year INTEGER,
  abstract TEXT,
  design TEXT,
  pdf_hash TEXT,
  pdf_url TEXT,
  metadata JSONB,
  retracted BOOLEAN DEFAULT FALSE,
  retraction_date DATE,
  retraction_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Extraction cache (to avoid re-parsing)
CREATE TABLE jc_extractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID REFERENCES jc_articles(id),
  study_json JSONB NOT NULL,
  equator_checklist JSONB,
  rob_scores JSONB,
  confidence_scores JSONB,
  similar_trials JSONB,
  extracted_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(article_id)
);

-- Literature searches (for Narrative Review)
CREATE TABLE jc_literature_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  presentation_id UUID REFERENCES jc_presentations(id),
  query TEXT NOT NULL,
  years_back INTEGER,
  total_results INTEGER,
  papers_used JSONB,
  search_date TIMESTAMPTZ DEFAULT NOW()
);

-- User feedback (continuous improvement)
CREATE TABLE jc_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  presentation_id UUID REFERENCES jc_presentations(id),
  user_id UUID REFERENCES auth.users(id),
  accuracy_rating INTEGER CHECK (accuracy_rating BETWEEN 1 AND 5),
  editability_rating INTEGER CHECK (editability_rating BETWEEN 1 AND 5),
  usefulness_rating INTEGER CHECK (usefulness_rating BETWEEN 1 AND 5),
  comments TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX idx_presentations_user ON jc_presentations(user_id);
CREATE INDEX idx_presentations_status ON jc_presentations(status);
CREATE INDEX idx_presentations_payment ON jc_presentations(payment_status);
CREATE INDEX idx_presentations_expiry ON jc_presentations(pptx_expiry);
CREATE INDEX idx_articles_doi ON jc_articles(doi);
CREATE INDEX idx_articles_hash ON jc_articles(pdf_hash);

-- Row Level Security (RLS) Policies
ALTER TABLE jc_presentations ENABLE ROW LEVEL SECURITY;
ALTER TABLE jc_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE jc_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE jc_literature_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE jc_feedback ENABLE ROW LEVEL SECURITY;

-- Presentations: Users can only see their own presentations
CREATE POLICY "Users can view their own presentations"
  ON jc_presentations FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own presentations"
  ON jc_presentations FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own presentations"
  ON jc_presentations FOR UPDATE
  USING (auth.uid() = user_id);

-- Articles: Public read access (cached data)
CREATE POLICY "Anyone can read articles"
  ON jc_articles FOR SELECT
  TO authenticated
  USING (true);

-- Extractions: Public read access (cached data)
CREATE POLICY "Anyone can read extractions"
  ON jc_extractions FOR SELECT
  TO authenticated
  USING (true);

-- Literature searches: Linked to presentation
CREATE POLICY "Users can view literature searches for their presentations"
  ON jc_literature_searches FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM jc_presentations
      WHERE jc_presentations.id = jc_literature_searches.presentation_id
      AND jc_presentations.user_id = auth.uid()
    )
  );

-- Feedback: Users can only submit/view their own feedback
CREATE POLICY "Users can view their own feedback"
  ON jc_feedback FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own feedback"
  ON jc_feedback FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Storage bucket for Journal Club files
INSERT INTO storage.buckets (id, name, public)
VALUES ('journal-club-files', 'journal-club-files', false);

-- Storage policies
CREATE POLICY "Users can upload their own files"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'journal-club-files' AND
    auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Users can download their own files"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'journal-club-files' AND
    auth.uid()::text = (storage.foldername(name))[1]
  );
