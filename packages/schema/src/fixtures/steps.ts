import type { RubricInput } from '../rubric';
import type { StepDefinitionInput } from '../step';
import type { Submission } from '../submission';

/*
 * Realistic step definitions, one per difficulty tier, from the DevOps beginner track.
 * Inputs as Studio would send them (defaults not applied).
 */

export const deployRubric: RubricInput = {
  id: '01938a00-0000-7000-8000-0000000a0001',
  title: { en: 'Deployment write-up' },
  criteria: [
    {
      id: 'diagnosis',
      label: { en: 'Diagnosis' },
      maxPoints: 4,
      guidance: {
        en: 'Names the real cause and the evidence that showed it (log line, status code).',
      },
    },
    {
      id: 'fix',
      label: { en: 'Fix' },
      maxPoints: 4,
      guidance: { en: 'The change is minimal, explained, and does not hard-code secrets.' },
    },
    {
      id: 'prevention',
      label: { en: 'Prevention' },
      maxPoints: 2,
      guidance: {
        en: 'Suggests one check that would catch this next time (CI step, health check).',
      },
    },
  ],
};

/** Beginner: practice step, checked automatically, full AI help. */
export const beginnerStep: StepDefinitionInput = {
  id: '01938a00-0000-7000-8000-00000000b001',
  type: 'practice',
  difficulty: 'beginner',
  title: { en: 'Run your first container', ur: 'اپنا پہلا کنٹینر چلائیں' },
  instructions: {
    en: 'Install Docker Desktop (or Docker Engine on Linux), run the hello-world image, and paste the full output. Then answer two questions about what happened.',
  },
  handIn: [
    {
      id: 'output',
      type: 'pasted_output',
      prompt: { en: 'Paste the output of `docker run hello-world`.' },
    },
    {
      id: 'quiz',
      type: 'multiple_choice',
      prompt: { en: 'Check your understanding.' },
      questions: [
        {
          id: 'image-vs-container',
          prompt: { en: 'What is the difference between an image and a container?' },
          options: [
            { id: 'a', label: { en: 'An image is a running container' } },
            { id: 'b', label: { en: 'A container is a running instance of an image' } },
            { id: 'c', label: { en: 'They are the same thing' } },
          ],
        },
        {
          id: 'pull',
          prompt: { en: 'Which steps did Docker take? Pick all that apply.' },
          multiSelect: true,
          options: [
            { id: 'pulled', label: { en: 'Pulled the image from Docker Hub' } },
            { id: 'created', label: { en: 'Created a new container' } },
            { id: 'vm', label: { en: 'Started a new virtual machine' } },
          ],
        },
      ],
    },
  ],
  checks: [
    { handInId: 'output', type: 'pasted_output', mustContain: ['Hello from Docker!'] },
    {
      handInId: 'quiz',
      type: 'multiple_choice',
      passMark: 1,
      answers: [
        {
          questionId: 'image-vs-container',
          correct: ['b'],
          explanation: { en: 'An image is a template; a container runs it.' },
        },
        { questionId: 'pull', correct: ['pulled', 'created'] },
      ],
    },
  ],
  passRule: { kind: 'automatic' },
  aiMode: 'practice_full',
  estimatedMinutes: 20,
  toolLevel: 'L1',
  hints: [
    { level: 1, text: { en: 'Is the Docker daemon running? Try `docker info`.' } },
    {
      level: 2,
      text: { en: 'On Windows, Docker Desktop must finish starting before the CLI works.' },
    },
  ],
  why: { en: 'Every later step builds and runs images; this proves your machine can.' },
};

/** Intermediate: graded, checks plus two peer approvals, hints-only AI. */
export const intermediateStep: StepDefinitionInput = {
  id: '01938a00-0000-7000-8000-00000000b002',
  type: 'graded',
  difficulty: 'intermediate',
  title: { en: 'Deploy with a health check' },
  instructions: {
    en: 'Containerise the sample app, add a /health endpoint, push to GitHub with a passing CI workflow, deploy it to a free host, and explain one decision you made.',
  },
  handIn: [
    { id: 'repo', type: 'github_repo', prompt: { en: 'Your repository (public) and branch.' } },
    { id: 'app', type: 'link', prompt: { en: 'The deployed app URL.' }, pathHint: '/health' },
    {
      id: 'decision',
      type: 'short_written',
      prompt: { en: 'Which base image did you choose and why?' },
      minWords: 40,
      maxWords: 300,
    },
  ],
  checks: [
    {
      handInId: 'repo',
      type: 'github_repo',
      rules: [
        { kind: 'file_exists', path: 'Dockerfile' },
        { kind: 'file_absent', path: '.env' },
        { kind: 'workflow_passed', workflowFile: '.github/workflows/ci.yml' },
      ],
    },
    { handInId: 'app', type: 'link', path: '/health', expectStatus: 200, bodyContains: 'ok' },
  ],
  passRule: {
    kind: 'combined',
    all: [{ kind: 'automatic' }, { kind: 'peers', requiredApprovals: 2 }],
  },
  rubricId: deployRubric.id,
  aiMode: 'graded_hint',
  estimatedMinutes: 120,
  toolLevel: 'L3',
  toolNotes: {
    safetyRules: [{ en: 'Never put secrets in the image or the repository.' }],
    noCardOption: { en: 'Use a free host that needs no card (check current terms).' },
  },
  plantedProblems: [
    {
      title: { en: 'A secret ends up in the image' },
      symptom: { en: 'docker history shows the .env file in a layer.' },
      realWorldContext: { en: 'Images are shared widely; secrets inside them leak.' },
    },
  ],
  hints: [
    {
      level: 1,
      text: { en: 'What does your host expect the app to listen on? Check its PORT variable.' },
    },
  ],
  solutionMarkers: ['ENV PORT=8080', 'COPY .env'],
};

/** Advanced: timed no-AI test, checks plus a teacher's final approval. */
export const advancedStep: StepDefinitionInput = {
  id: '01938a00-0000-7000-8000-00000000b003',
  type: 'no_ai_test',
  difficulty: 'advanced',
  title: { en: 'Fix a broken deployment (no AI)' },
  instructions: {
    en: 'A teammate pushed a change and production is down. Without AI tools, find the cause, fix it on a branch, and write a short incident note. You have 60 minutes.',
  },
  handIn: [
    {
      id: 'fix',
      type: 'github_repo',
      prompt: { en: 'Branch with your fix.' },
      branch: 'fix/outage',
    },
    {
      id: 'proof',
      type: 'file_upload',
      prompt: { en: 'Screenshot of the app working again.' },
      accept: ['png', 'jpeg'],
      maxFiles: 2,
    },
    {
      id: 'incident',
      type: 'short_written',
      prompt: { en: 'Incident note: cause, fix, and how to prevent it.' },
      minWords: 80,
      maxWords: 600,
    },
  ],
  checks: [
    {
      handInId: 'fix',
      type: 'github_repo',
      rules: [{ kind: 'workflow_passed', workflowFile: '.github/workflows/ci.yml' }],
    },
    { handInId: 'proof', type: 'file_upload', minFiles: 1 },
  ],
  passRule: { kind: 'combined', all: [{ kind: 'automatic' }, { kind: 'teacher' }] },
  rubricId: deployRubric.id,
  aiMode: 'disabled',
  timeLimitMinutes: 60,
  assessmentKey: 'deploy-fix-outage',
  toolLevel: 'L3',
  toolNotes: {
    safetyRules: [{ en: 'Work only in your own account.' }],
    noCardOption: { en: 'The provided repository runs locally with Docker.' },
  },
  plantedProblems: [
    {
      title: { en: 'The host probes the wrong path' },
      symptom: { en: 'The app is up but the platform marks it unhealthy.' },
      realWorldContext: { en: 'Renamed endpoints break health checks after deploys.' },
    },
    {
      title: { en: 'CI lost a variable' },
      symptom: { en: 'The pipeline fails at the smoke test.' },
      realWorldContext: { en: 'Workflow edits often drop environment settings.' },
    },
  ],
  solutionMarkers: ['healthCheckPath: /healthz'],
};

export const tieredSteps = {
  beginner: beginnerStep,
  intermediate: intermediateStep,
  advanced: advancedStep,
};

const sha = (c: string) => c.repeat(64);

export const advancedSubmission: Submission = {
  stepVersionId: '01938a00-0000-7000-8000-00000000c003',
  rubricVersionId: '01938a00-0000-7000-8000-00000000c0a1',
  state: 'submitted',
  snapshot: {
    takenAt: '2026-12-12T10:00:00.000Z',
    items: [
      {
        handInId: 'fix',
        type: 'github_repo',
        owner: 'learner-a',
        repo: 'deploy-app',
        branch: 'fix/outage',
        commitSha: 'a'.repeat(40),
        treeSha: 'b'.repeat(40),
        pushedAt: '2026-12-12T09:55:00.000Z',
      },
      {
        handInId: 'proof',
        type: 'file_upload',
        files: [
          {
            storageKey: 'tenants/t1/uploads/abc.png',
            fileName: 'working.png',
            kind: 'png',
            sizeBytes: 182_000,
            sha256: sha('c'),
          },
        ],
      },
      {
        handInId: 'incident',
        type: 'short_written',
        text: 'The health check path changed...',
        sha256: sha('d'),
      },
    ],
  },
};
