import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// GET /api/workflows/[id] - Get workflow details with artifacts
export async function GET(request: NextRequest, { params }: RouteParams) {
    try {
        const { id } = await params;

        // Get workflow
        const { data: workflow, error: workflowError } = await supabase
            .from('workflows')
            .select('*')
            .eq('id', id)
            .single();

        if (workflowError) {
            return NextResponse.json({ error: workflowError.message }, { status: 404 });
        }

        // Get artifacts
        const { data: artifacts, error: artifactsError } = await supabase
            .from('workflow_artifacts')
            .select('*')
            .eq('workflow_id', id)
            .order('created_at', { ascending: true });

        if (artifactsError) {
            return NextResponse.json({ error: artifactsError.message }, { status: 500 });
        }

        return NextResponse.json({ workflow, artifacts });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

// PATCH /api/workflows/[id] - Update workflow (approve/request changes/terminate)
export async function PATCH(request: NextRequest, { params }: RouteParams) {
    try {
        const { id } = await params;
        const body = await request.json();
        const { action, feedback, artifactId } = body;

        if (!action || !['approve', 'request_changes', 'terminate'].includes(action)) {
            return NextResponse.json(
                { error: 'Invalid action. Must be: approve, request_changes, or terminate' },
                { status: 400 }
            );
        }

        if (action === 'terminate') {
            // Terminate the workflow
            const { data, error } = await supabase
                .from('workflows')
                .update({ status: 'terminated' })
                .eq('id', id)
                .select()
                .single();

            if (error) {
                return NextResponse.json({ error: error.message }, { status: 500 });
            }

            return NextResponse.json({ workflow: data, message: 'Workflow terminated' });
        }

        if (action === 'approve' && artifactId) {
            // Approve the artifact
            const { error: artifactError } = await supabase
                .from('workflow_artifacts')
                .update({ approved: true })
                .eq('id', artifactId);

            if (artifactError) {
                return NextResponse.json({ error: artifactError.message }, { status: 500 });
            }

            // Get current workflow to determine next stage
            const { data: workflow, error: workflowError } = await supabase
                .from('workflows')
                .select('*')
                .eq('id', id)
                .single();

            if (workflowError) {
                return NextResponse.json({ error: workflowError.message }, { status: 500 });
            }

            // Determine next stage
            let nextStatus = workflow.status;
            if (workflow.status === 'prd') {
                nextStatus = 'research';
            } else if (workflow.status === 'research') {
                nextStatus = 'prp';
            } else if (workflow.status === 'prp') {
                nextStatus = 'completed';
            }

            // Update workflow status
            const { data: updatedWorkflow, error: updateError } = await supabase
                .from('workflows')
                .update({ status: nextStatus, current_stage: nextStatus })
                .eq('id', id)
                .select()
                .single();

            if (updateError) {
                return NextResponse.json({ error: updateError.message }, { status: 500 });
            }

            return NextResponse.json({
                workflow: updatedWorkflow,
                message: `Artifact approved. Moving to ${nextStatus} stage.`
            });
        }

        if (action === 'request_changes' && artifactId && feedback) {
            // Store feedback for the artifact
            const { error: artifactError } = await supabase
                .from('workflow_artifacts')
                .update({ feedback })
                .eq('id', artifactId);

            if (artifactError) {
                return NextResponse.json({ error: artifactError.message }, { status: 500 });
            }

            return NextResponse.json({
                message: 'Feedback recorded. Re-execute to generate new version.'
            });
        }

        return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
