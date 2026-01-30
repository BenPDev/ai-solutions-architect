import OpenAI from 'openai';
import { supabase } from '../supabase';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

export interface PRPAgentResult {
    success: boolean;
    stages: PRPStage[];
    error?: string;
}

export interface PRPStage {
    stage: number;
    title: string;
    content: string;
}

// Antigravity-specific context for RAG
const ANTIGRAVITY_CONTEXT = `
# Antigravity Best Practices

## Tool Usage
- Use task_boundary tool to indicate task progress and mode changes
- Use notify_user tool to communicate with users during active tasks
- Always start complex tasks with PLANNING mode, then move to EXECUTION, then VERIFICATION

## Agent Workflows
- Create implementation_plan.md for complex changes
- Update task.md to track progress
- Create walkthrough.md after completing work

## Code Generation
- Follow mobile-first responsive design
- Use TypeScript strict mode
- Implement proper error handling
- Write accessible HTML with semantic tags

## Project Structure  
- Use src/ directory structure
- Separate components, lib, and app directories
- Create reusable components in components/ folder
`;

async function getRAGContext(query: string): Promise<string> {
    try {
        // For MVP, we'll use the hardcoded context
        // In production, this would query the rag_documents table with embeddings
        const { data: docs } = await supabase
            .from('rag_documents')
            .select('content')
            .limit(5);

        if (docs && docs.length > 0) {
            return docs.map(d => d.content).join('\n\n');
        }

        return ANTIGRAVITY_CONTEXT;
    } catch {
        return ANTIGRAVITY_CONTEXT;
    }
}

const PRP_SYSTEM_PROMPT = `You are a PRP (Prompt-Ready Package) Agent that generates optimized prompts for AI coding assistants like Antigravity.

Your goal is to create actionable, specific prompts that will help an AI coding assistant implement the features described in the PRD.

Generate prompts in 4 stages:

## Stage 1: Planning & Architecture
Prompts for setting up project structure, defining architecture, and creating foundational files.

## Stage 2: Implementation
Prompts for implementing core features, one feature at a time.

## Stage 3: Testing & Verification
Prompts for testing the implementation and verifying functionality.

## Stage 4: Optimization & Polish
Prompts for optimizing performance, improving UX, and final touches.

For each stage, generate 2-4 specific prompts that:
1. Are actionable and specific
2. Reference the PRD requirements
3. Include context from the research findings
4. Follow the platform's best practices (provided as context)
5. Are self-contained but build on previous stages

Format each prompt as a markdown code block with clear instructions.`;

export async function generatePRPs(
    prdContent: string,
    researchContent: string,
    onStream?: (chunk: string) => void
): Promise<PRPAgentResult> {
    try {
        const ragContext = await getRAGContext(prdContent);

        const stages: PRPStage[] = [];
        const stageNames = [
            'Planning & Architecture',
            'Implementation',
            'Testing & Verification',
            'Optimization & Polish'
        ];

        for (let i = 0; i < 4; i++) {
            const stageNum = i + 1;

            const response = await openai.chat.completions.create({
                model: 'gpt-4',
                messages: [
                    { role: 'system', content: PRP_SYSTEM_PROMPT },
                    {
                        role: 'user',
                        content: `
## PRD Content:
${prdContent}

## Research Findings:
${researchContent}

## Platform Best Practices (Antigravity):
${ragContext}

Generate Stage ${stageNum}: ${stageNames[i]} prompts.

The prompts should be ready to paste directly into Antigravity to start development.
Each prompt should be self-contained with clear context and expected outcomes.
            `
                    }
                ],
                temperature: 0.7,
                max_completion_tokens: 2500,
                stream: true,
            });

            let content = '';

            for await (const chunk of response) {
                const delta = chunk.choices[0]?.delta?.content || '';
                if (delta) {
                    content += delta;
                    if (onStream) {
                        onStream(delta);
                    }
                }
            }

            if (content) {
                stages.push({
                    stage: stageNum,
                    title: `prp-stage-${stageNum}: ${stageNames[i]}`,
                    content
                });
            }
        }

        if (stages.length === 0) {
            return { success: false, stages: [], error: 'Failed to generate any PRP stages' };
        }

        return { success: true, stages };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { success: false, stages: [], error: errorMessage };
    }
}
