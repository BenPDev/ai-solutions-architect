import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Types for our database
export interface Workflow {
  id: string;
  status: 'pending' | 'prd' | 'research' | 'prp' | 'completed' | 'terminated';
  current_stage: string;
  user_input: string;
  created_at: string;
  updated_at: string;
}

export interface WorkflowArtifact {
  id: string;
  workflow_id: string;
  artifact_type: 'prd' | 'research' | 'prp-stage-1' | 'prp-stage-2' | 'prp-stage-3' | 'prp-stage-4';
  content: string;
  version: number;
  approved: boolean;
  feedback: string | null;
  created_at: string;
}

export interface RagDocument {
  id: string;
  title: string;
  content: string;
  embedding: number[];
  source: string;
  doc_type: string;
  created_at: string;
}
