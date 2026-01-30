import OpenAI from 'openai';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

export interface ResearchAgentResult {
    success: boolean;
    content: string;
    repositories?: GitHubRepo[];
    error?: string;
}

interface GitHubRepo {
    name: string;
    full_name: string;
    description: string;
    html_url: string;
    stargazers_count: number;
    language: string;
    topics: string[];
}

interface GitHubSearchResponse {
    items: GitHubRepo[];
}

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

async function searchGitHub(query: string): Promise<GitHubRepo[]> {
    const headers: HeadersInit = {
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'AI-Solutions-Architect',
    };

    if (GITHUB_TOKEN) {
        headers['Authorization'] = `token ${GITHUB_TOKEN}`;
    }

    try {
        const response = await fetch(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=10`,
            { headers }
        );

        if (!response.ok) {
            console.error('GitHub API error:', response.status);
            return [];
        }

        const data: GitHubSearchResponse = await response.json();
        return data.items || [];
    } catch (error) {
        console.error('GitHub search failed:', error);
        return [];
    }
}

const RESEARCH_SYSTEM_PROMPT = `You are a Research Agent that analyzes GitHub repositories and provides actionable recommendations for development projects.

Given a PRD and repository search results, generate a research.md document with:

# Research Findings

## Executive Summary
Brief overview of research findings and key recommendations.

## Relevant Repositories

For each relevant repository found:
### [Repository Name]
- **URL**: [link]
- **Stars**: [count]
- **Language**: [primary language]
- **Description**: [what it does]
- **Relevance**: [why it's relevant to the project]

## Recommended Patterns & Libraries

### Architecture Patterns
- Pattern 1: [description and when to use]
- Pattern 2: [description and when to use]

### Libraries & Frameworks
| Library | Purpose | Recommendation |
|---------|---------|----------------|
| [name]  | [purpose] | [use/avoid and why] |

## Best Practices
Based on the repositories analyzed:
1. [Practice 1]
2. [Practice 2]
3. [Practice 3]

## Anti-Patterns to Avoid
1. [Anti-pattern 1]: Why and what to do instead
2. [Anti-pattern 2]: Why and what to do instead

## Implementation Recommendations
Specific suggestions based on the PRD requirements:
1. [Recommendation 1]
2. [Recommendation 2]
3. [Recommendation 3]

---

Be specific and actionable. Reference actual repositories when making recommendations.`;

export async function conductResearch(prdContent: string, onStream?: (chunk: string) => void): Promise<ResearchAgentResult> {
    try {
        // Extract keywords from PRD for GitHub search
        const keywordResponse = await openai.chat.completions.create({
            model: 'gpt-5',
            messages: [
                {
                    role: 'system',
                    content: 'Extract 3-5 search keywords or phrases from this PRD that would help find relevant GitHub repositories. Return only the keywords, one per line.'
                },
                { role: 'user', content: prdContent }
            ],
            temperature: 0.3,
            max_completion_tokens: 200,
        });

        const keywords = keywordResponse.choices[0]?.message?.content?.split('\n').filter(k => k.trim()) || [];

        // Search GitHub for each keyword
        const allRepos: GitHubRepo[] = [];
        for (const keyword of keywords.slice(0, 3)) { // Limit to 3 searches
            const repos = await searchGitHub(keyword);
            allRepos.push(...repos);
        }

        // Deduplicate repos by full_name
        const uniqueRepos = Array.from(
            new Map(allRepos.map(repo => [repo.full_name, repo])).values()
        ).slice(0, 10); // Top 10 unique repos

        // Generate research document with streaming
        const repoSummary = uniqueRepos.map(repo =>
            `- ${repo.full_name} (${repo.stargazers_count} stars): ${repo.description || 'No description'}`
        ).join('\n');

        const response = await openai.chat.completions.create({
            model: 'gpt-5',
            messages: [
                { role: 'system', content: RESEARCH_SYSTEM_PROMPT },
                {
                    role: 'user',
                    content: `## PRD Content:\n${prdContent}\n\n## GitHub Repositories Found:\n${repoSummary}\n\nGenerate a comprehensive research.md document based on this PRD and the repositories found.`
                }
            ],
            temperature: 0.7,
            max_completion_tokens: 3000,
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

        if (!content) {
            return { success: false, content: '', error: 'No response from OpenAI' };
        }

        return { success: true, content, repositories: uniqueRepos };
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        return { success: false, content: '', error: errorMessage };
    }
}
