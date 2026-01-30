import { NextRequest, NextResponse } from 'next/server';
import { supabase, Workflow } from '@/lib/supabase';

// GET /api/workflows - List all workflows
export async function GET() {
    try {
        const { data, error } = await supabase
            .from('workflows')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 500 });
        }

        return NextResponse.json({ workflows: data });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

// POST /api/workflows - Create new workflow
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { userInput } = body;

        if (!userInput || typeof userInput !== 'string') {
            return NextResponse.json(
                { error: 'userInput is required' },
                { status: 400 }
            );
        }

        const { data, error } = await supabase
            .from('workflows')
            .insert({
                user_input: userInput,
                status: 'pending',
                current_stage: 'init',
            })
            .select()
            .single();

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 500 });
        }

        return NextResponse.json({ workflow: data as Workflow }, { status: 201 });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
