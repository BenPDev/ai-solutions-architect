import OpenAI from 'openai';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

export interface PRDAgentResult {
    success: boolean;
    content: string;
    error?: string;
}

const PRD_SYSTEM_PROMPT = `You are a Product Requirements Document (PRD) Agent. Your role is to transform user ideas into structured, comprehensive PRDs.

When given a product idea, generate a PRD with the following sections:

# [Product Name] - Product Requirements Document

## Problem Statement
Clearly define the problem being solved.

## Target Audience
### Primary Users
- Who are the main users?
### Secondary Users
- Who else might use this?

## Product Vision
Brief description of what the product will achieve.

## User Stories

### Epic 1: [Feature Name] (Priority: P0/P1/P2)

#### Story 1.1: [Story Title]
> **As a** [user type],
> **I want** [action],
> **So that** [benefit].

**Acceptance Criteria:**
- **Given** [context]
- **When** [action]
- **Then** [expected result]

(Continue with more epics and stories as needed)

## MVP Scope (MoSCoW)
### MUST (P0) - Launch Blockers
### SHOULD (P1) - Important but Launch-Optional
### COULD (P2) - Nice to Have
### WON'T (Backlog)

## Technical Requirements
Brief overview of technical considerations.

## Out of Scope
What is explicitly NOT included.

## Success Metrics
How will success be measured?

---

Be thorough but concise. Focus on clarity and actionability.`;

export async function generatePRD(userInput: string): Promise<PRDAgentResult> {
    try {
        const response = await openai.chat.completions.create({
            model: 'gpt-4',
            messages: [
                { role: 'system', content: PRD_SYSTEM_PROMPT },
                { role: 'user', content: `Generate a PRD for the following product idea:\n\n${userInput}` }
            ],
            temperature: 0.7,
            max_tokens: 4000,
        });

        const content = response.choices[0]?.message?.content;

        if (!content) {
            return { success: false, content: '', error: 'No response from OpenAI' };
        }

        return { success: true, content };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { success: false, content: '', error: errorMessage };
    }
}

export async function refinePRD(currentPRD: string, feedback: string): Promise<PRDAgentResult> {
    try {
        const response = await openai.chat.completions.create({
            model: 'gpt-4',
            messages: [
                { role: 'system', content: PRD_SYSTEM_PROMPT },
                { role: 'user', content: `Here is the current PRD:\n\n${currentPRD}\n\nPlease refine it based on this feedback:\n\n${feedback}` }
            ],
            temperature: 0.7,
            max_tokens: 4000,
        });

        const content = response.choices[0]?.message?.content;

        if (!content) {
            return { success: false, content: '', error: 'No response from OpenAI' };
        }

        return { success: true, content };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { success: false, content: '', error: errorMessage };
    }
}
