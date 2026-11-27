import Link from "next/link";
import { db, getSettings } from "@/lib/db";
import { followupRules, followupSystemPrompt, pitchRules, pitchSystemPrompt, profileBlock } from "@/lib/ai";
import { resetMessagingAction, saveMessagingAction } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Flash, PageHeader, fmtDate } from "@/components/ui";

export const maxDuration = 60;

type Example = { step: number; subject: string; body: string; status: string; created_at: Date; show_id: number; title: string };

function StepCard({
  step,
  title,
  timing,
  description,
  field,
  rules,
  example,
}: {
  step: number;
  title: string;
  timing: string;
  description: string;
  field: string;
  rules: string;
  example: Example | undefined;
}) {
  return (
    <section className="card mb-5 p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-xl">{title}</h2>
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">{timing}</span>
      </div>
      <p className="mb-4 text-sm text-muted">{description}</p>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label className="label" htmlFor={field}>
            Instructions to the writer (edit me)
          </label>
          <textarea
            id={field}
            name={field}
            defaultValue={rules}
            rows={step === 0 ? 14 : 7}
            className="input font-mono text-xs leading-relaxed"
          />
        </div>
        <div>
          <div className="label">Most recent example</div>
          {example ? (
            <div className="rounded-lg bg-paper p-4 text-sm">
              <div className="mb-2 text-xs text-muted">
                <Link href={`/shows/${example.show_id}`} className="font-medium text-ink hover:underline">
                  {example.title}
                </Link>{" "}
                · {example.status} · {fmtDate(example.created_at)}
              </div>
              <div className="mb-2 font-medium">{step === 0 ? example.subject : `Re: ${example.subject}`}</div>
              <div className="whitespace-pre-wrap leading-relaxed">{example.body}</div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">
              Nothing written yet. The first one will show up here as soon as it&apos;s drafted.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ProfileRow({ label, children }: { label: string; children: string }) {
  return (
    <div className="border-t border-line py-3 first:border-t-0">
      <div className="label">{label}</div>
      <div className="whitespace-pre-wrap text-sm leading-relaxed">{children || "—"}</div>
    </div>
  );
}

export default async function MessagingPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const s = await getSettings();
  const examples = (await db()`
    select distinct on (p.step) p.step, p.subject, p.body, p.status, p.created_at, sh.id as show_id, sh.title
    from pitches p join shows sh on sh.id = p.show_id
    where p.step between 0 and 2 and length(trim(p.body)) > 40
    order by p.step, p.created_at desc`) as unknown as Example[];
  const ex = (n: number) => examples.find((e) => e.step === n);

  const day1 = s.followup1_days;
  const day2 = s.followup1_days + s.followup2_days;

  return (
    <>
      <PageHeader
        title="Messaging"
        subtitle="What goes out, when, and exactly what the writer is told. Edit the instructions and save; new drafts follow them."
      />
      <Flash msg={msg} />

      {s.auto_approve_followups ? (
        <div className="mb-6 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
          Follow-ups are set to <strong>auto-approve</strong>, so they send without your review.{" "}
          <Link href="/settings" className="font-medium underline">
            Turn that off in Settings
          </Link>{" "}
          if you want to read each one first.
        </div>
      ) : (
        <div className="mb-6 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Every message, including follow-ups, waits in the Approval queue for you to read, edit and approve.
        </div>
      )}

      <form>
        <StepCard
          step={0}
          title="1. The pitch"
          timing="Day 0"
          description="The first email to the host. Written fresh for each show from Kathy's profile and the show's recent episodes."
          field="pitch_rules"
          rules={pitchRules(s)}
          example={ex(0)}
        />
        <StepCard
          step={1}
          title="2. Follow-up 1"
          timing={`Day ${day1} if no reply`}
          description="A short reply in the same email thread, adding one new angle."
          field="followup1_rules"
          rules={followupRules(s, 1)}
          example={ex(1)}
        />
        <StepCard
          step={2}
          title="3. Follow-up 2"
          timing={`Day ${day2} if no reply`}
          description="A last note that closes the loop politely. After this, the sequence ends."
          field="followup2_rules"
          rules={followupRules(s, 2)}
          example={ex(2)}
        />
        <div className="mb-10 flex flex-wrap items-center gap-2">
          <SubmitButton className="btn-primary" formAction={saveMessagingAction} pendingText="Saving…">
            Save messaging
          </SubmitButton>
          <SubmitButton formAction={resetMessagingAction} pendingText="Resetting…">
            Reset all to defaults
          </SubmitButton>
          <span className="text-xs text-muted">Changes apply to new drafts only. Use Rewrite in the queue to redo an existing one.</span>
        </div>
      </form>

      <section className="card mb-5 p-5">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-xl">What the writer knows about Kathy</h2>
          <Link href="/settings" className="text-sm font-medium text-accent hover:underline">
            Edit in Settings →
          </Link>
        </div>
        <p className="mb-3 text-sm text-muted">
          Every draft is built from this. The writer is told to use only these facts. Check the numbers here are current.
        </p>
        <ProfileRow label="Who she is">{s.offer}</ProfileRow>
        <ProfileRow label="Proof points">{s.proof}</ProfileRow>
        <ProfileRow label="The ask">{s.ask}</ProfileRow>
        <ProfileRow label="Topics">{s.topics}</ProfileRow>
        <ProfileRow label="Voice">{s.voice}</ProfileRow>
        <ProfileRow label="Subject lines">{s.subject_lines.join("\n")}</ProfileRow>
        <ProfileRow label="Signature">{s.signature}</ProfileRow>
      </section>

      <details className="card p-5">
        <summary className="cursor-pointer text-sm font-medium">Show the exact text sent to Claude</summary>
        <p className="mt-3 text-xs text-muted">
          For each draft the writer also receives the show&apos;s description, host details and recent episodes
          (and, for follow-ups, the original pitch).
        </p>
        <div className="label mt-4">Pitch instructions</div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs leading-relaxed">{pitchSystemPrompt(s)}</pre>
        <div className="label mt-4">Follow-up 1 instructions</div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs leading-relaxed">{followupSystemPrompt(s, 1)}</pre>
        <div className="label mt-4">Follow-up 2 instructions</div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs leading-relaxed">{followupSystemPrompt(s, 2)}</pre>
        <div className="label mt-4">Kathy&apos;s profile as the writer sees it</div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-paper p-3 text-xs leading-relaxed">{profileBlock(s)}</pre>
      </details>
    </>
  );
}
