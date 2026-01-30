import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { generatePRD, refinePRD } from '@/lib/agents/prd-agent';
import { conductResearch } from '@/lib/agents/research-agent';
import { generatePRPs } from '@/lib/agents/prp-agent';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// POST /api/workflows/[id]/execute - Execute the next stage
export async function POST(request: NextRequest, { params }: RouteParams) {
    try {
        const { id } = await params;

        // Get current workflow
        const { data: workflow, error: workflowError } = await supabase
            .from('workflows')
            .select('*')
            .eq('id', id)
            .single();

        if (workflowError || !workflow) {
            return NextResponse.json({ error: 'Workflow not found' }, { status: 404 });
        }

        if (workflow.status === 'completed' || workflow.status === 'terminated') {
            return NextResponse.json({
                error: 'Workflow is already completed or terminated'
            }, { status: 400 });
        }

        // Get existing artifacts
        const { data: artifacts } = await supabase
            .from('workflow_artifacts')
            .select('*')
            .eq('workflow_id', id)
            .order('created_at', { ascending: true });

        const existingArtifacts = artifacts || [];

        // Execute based on current stage
        if (workflow.status === 'pending') {
            // Execute PRD Agent
            const result = await generatePRD(workflow.user_input);

            if (!result.success) {
                return NextResponse.json({ error: result.error }, { status: 500 });
            }

            // Save PRD artifact
            const { data: artifact, error: artifactError } = await supabase
                .from('workflow_artifacts')
                .insert({
                    workflow_id: id,
                    artifact_type: 'prd',
                    content: result.content,
                    version: 1,
                    approved: false,
                })
                .select()
                .single();

            if (artifactError) {
                return NextResponse.json({ error: artifactError.message }, { status: 500 });
            }

            // Update workflow status
            await supabase
                .from('workflows')
                .update({ status: 'prd', current_stage: 'prd' })
                .eq('id', id);

            return NextResponse.json({
                stage: 'prd',
                artifact,
                message: 'PRD generated. Please review and approve or request changes.',
            });
        }

        if (workflow.status === 'prd') {
            // Check if PRD needs refinement or if we should proceed to research
            const prdArtifact = existingArtifacts.find(a => a.artifact_type === 'prd');

            if (prdArtifact?.feedback && !prdArtifact.approved) {
                // Refine PRD based on feedback
                const result = await refinePRD(prdArtifact.content, prdArtifact.feedback);

                if (!result.success) {
                    return NextResponse.json({ error: result.error }, { status: 500 });
                }

                // Update PRD artifact with new version
                const newVersion = (prdArtifact.version || 1) + 1;
                const { data: artifact, error: artifactError } = await supabase
                    .from('workflow_artifacts')
                    .update({
                        content: result.content,
                        version: newVersion,
                        feedback: null,
                    })
                    .eq('id', prdArtifact.id)
                    .select()
                    .single();

                if (artifactError) {
                    return NextResponse.json({ error: artifactError.message }, { status: 500 });
                }

                return NextResponse.json({
                    stage: 'prd',
                    artifact,
                    message: `PRD refined (v${newVersion}). Please review and approve or request changes.`,
                });
            }

            return NextResponse.json({
                error: 'PRD must be approved before proceeding to research stage.',
            }, { status: 400 });
        }

        if (workflow.status === 'research') {
            // Execute Research Agent
            const prdArtifact = existingArtifacts.find(a => a.artifact_type === 'prd');

            if (!prdArtifact) {
                return NextResponse.json({ error: 'PRD artifact not found' }, { status: 400 });
            }

            const result = await conductResearch(prdArtifact.content);

            if (!result.success) {
                return NextResponse.json({ error: result.error }, { status: 500 });
            }

            // Save research artifact
            const { data: artifact, error: artifactError } = await supabase
                .from('workflow_artifacts')
                .insert({
                    workflow_id: id,
                    artifact_type: 'research',
                    content: result.content,
                    version: 1,
                    approved: false,
                })
                .select()
                .single();

            if (artifactError) {
                return NextResponse.json({ error: artifactError.message }, { status: 500 });
            }

            return NextResponse.json({
                stage: 'research',
                artifact,
                repositories: result.repositories,
                message: 'Research completed. Please review and approve or request changes.',
            });
        }

        if (workflow.status === 'prp') {
            // Execute PRP Agent
            const prdArtifact = existingArtifacts.find(a => a.artifact_type === 'prd');
            const researchArtifact = existingArtifacts.find(a => a.artifact_type === 'research');

            if (!prdArtifact || !researchArtifact) {
                return NextResponse.json({
                    error: 'PRD and Research artifacts required'
                }, { status: 400 });
            }

            const result = await generatePRPs(prdArtifact.content, researchArtifact.content);

            if (!result.success) {
                return NextResponse.json({ error: result.error }, { status: 500 });
            }

            // Save PRP artifacts (one per stage)
            const savedArtifacts = [];
            for (const stage of result.stages) {
                const artifactType = `prp-stage-${stage.stage}` as 'prp-stage-1' | 'prp-stage-2' | 'prp-stage-3' | 'prp-stage-4';

                const { data: artifact, error: artifactError } = await supabase
                    .from('workflow_artifacts')
                    .insert({
                        workflow_id: id,
                        artifact_type: artifactType,
                        content: stage.content,
                        version: 1,
                        approved: false,
                    })
                    .select()
                    .single();

                if (!artifactError && artifact) {
                    savedArtifacts.push(artifact);
                }
            }

            return NextResponse.json({
                stage: 'prp',
                artifacts: savedArtifacts,
                message: 'PRP prompts generated. Review and download when ready.',
            });
        }

        return NextResponse.json({ error: 'Unknown workflow state' }, { status: 400 });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
