/**
 * Seed track: "Deploy your first app".
 *
 * This content was drafted with an AI assistant, so it is seeded as AI-generated and unreviewed.
 * A teacher must confirm every step (POST /steps/:id/confirm-review) and approve the track
 * before learners can see it, which is the same rule the platform enforces for all AI content.
 *
 * Free tiers and quotas mentioned here change often; they are phrased as "check current terms"
 * and must be verified by the reviewing teacher.
 */
import type { CreateProjectDto, CreateStepDto } from '../../src/content/dto/content.dto';

const t = (en: string) => ({ en });

export const DEPLOY_TRACK_ID = '01938a00-0000-7000-8000-00000000d001';

export const deployTrack = {
  title: t('Deploy your first app'),
  summary: t(
    'Take a tiny web app from your laptop to a public URL: Linux shell, Git and GitHub, Docker, Docker Compose, CI with GitHub Actions, and a real deployment. Every step uses free tools, and the cloud step has a path that needs no credit card.',
  ),
  subject: 'DevOps',
  level: 'beginner' as const,
  languages: ['en' as const],
  defaultAiMode: 'hints_only' as const,
};

const SERVER_JS = [
  "const http = require('http');",
  'const port = Number(process.env.PORT || 3000);',
  "const host = process.env.HOST || '127.0.0.1';",
  "if (!process.env.APP_NAME) throw new Error('APP_NAME is not set');",
  'http.createServer((req, res) => {',
  "  if (req.url === '/health') {",
  "    res.writeHead(200, { 'Content-Type': 'application/json' });",
  "    return res.end(JSON.stringify({ status: 'ok', app: process.env.APP_NAME }));",
  '  }',
  "  res.end('Hello from ' + process.env.APP_NAME);",
  '}).listen(port, host, () => console.log(`listening on ${host}:${port}`));',
].join('\n');

const GITHUB_SAFETY = [
  t('Never put real passwords or API keys in a repository, even a private one.'),
  t('If a secret was ever pushed, treat it as leaked: rotate it, even after deleting the file.'),
];

export const deployProjects: (CreateProjectDto & { steps: CreateStepDto[] })[] = [
  // ───────────────────────── Project 1 ─────────────────────────
  {
    title: t('Get your tools ready'),
    goal: t(
      'Work comfortably in a Linux shell and publish code to GitHub the way teams do at work.',
    ),
    steps: [
      {
        title: t('Find your way around the Linux shell'),
        task: t(
          'Open a Linux shell (WSL on Windows, Terminal on macOS/Linux, or Git Bash). Create a folder called first-app, create a script deploy.sh inside it that prints "deploying", and run it with ./deploy.sh. Then check which version of Node.js you have with node --version (install Node.js LTS if it is missing).',
        ),
        plantedProblems: [
          {
            title: t('The script will not run'),
            symptom: t('Running ./deploy.sh prints: bash: ./deploy.sh: Permission denied'),
            realWorldContext: t(
              'Scripts copied from chat apps, emails or Windows folders often lose their "executable" flag. Deploy scripts fail on servers for exactly this reason.',
            ),
          },
          {
            title: t('The shell cannot find a program you just installed'),
            symptom: t('node --version prints: node: command not found'),
            realWorldContext: t(
              'Tools installed for one user or one shell are not always on the PATH of another. This is a very common "it works on my machine" cause.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t(
              'Read the error word by word. Is the shell saying the file does not exist, or that it is not allowed to run it?',
            ),
          },
          {
            level: 2,
            text: t(
              'Files have permissions for reading, writing and executing. Look at them with ls -l and compare deploy.sh with a program that does run.',
            ),
          },
          {
            level: 3,
            text: t(
              'The fix is a single command that changes the permission bits of deploy.sh. For "command not found", check where the program was installed and whether that folder is listed in echo $PATH.',
            ),
          },
        ],
        maxHints: 3,
        why: t(
          'Linux decides whether a file may run by its permission bits, not by its name. A script needs the execute bit for its owner. When you type a command name, the shell searches only the folders listed in PATH, in order. Knowing these two rules explains most "it will not run" problems on servers.',
        ),
        toolLevel: 'L1',
        toolNotes: {
          freeAlternative: t(
            'WSL (Windows), the built-in Terminal (macOS/Linux) or Git Bash. All free.',
          ),
        },
        checkType: 'quiz',
        checkConfig: {
          questions: [
            {
              prompt: t('./deploy.sh says "Permission denied". What is the most likely cause?'),
              options: [
                t('The file does not exist'),
                t('The file is missing the execute permission'),
                t('The disk is full'),
                t('Bash is not installed'),
              ],
              correct: [1],
            },
            {
              prompt: t('Which variable decides where the shell looks for commands like node?'),
              options: [t('HOME'), t('PATH'), t('SHELL'), t('USER')],
              correct: [1],
            },
            {
              prompt: t('Which command shows the permissions of files in the current folder?'),
              options: [t('ls -l'), t('cd -p'), t('pwd -l'), t('cat -p')],
              correct: [0],
            },
          ],
          passMark: 1,
        },
        solutionMarkers: ['chmod +x deploy.sh', 'chmod +x', 'chmod 755'],
        estimatedMinutes: 30,
      },
      {
        title: t('Put the starter app on GitHub'),
        task: t(
          `In your first-app folder create server.js with this code:\n\n${SERVER_JS}\n\nCreate a .env file with the line APP_NAME=first-app. Create a new public repository on GitHub, initialise Git locally, commit your files and push them. Your repository must contain server.js and a .gitignore, and must NOT contain .env.`,
        ),
        plantedProblems: [
          {
            title: t('A secret file ends up on GitHub'),
            symptom: t(
              'After "git add ." and pushing, the .env file is visible in your public repository.',
            ),
            realWorldContext: t(
              'Bots scan public GitHub repositories for keys within minutes. Leaked cloud keys are a common cause of surprise bills and data breaches.',
            ),
          },
          {
            title: t('GitHub rejects your push'),
            symptom: t(
              'git push fails with: ! [rejected] main -> main (fetch first) ... Updates were rejected because the remote contains work that you do not have locally.',
            ),
            realWorldContext: t(
              'This happens when the repository was created with a README or someone else pushed first. Teams hit it every day.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t('Git only ignores files you tell it to ignore. Which file tells Git that?'),
          },
          {
            level: 2,
            text: t(
              'A file that is already committed stays tracked even after you add it to the ignore list. You also need to stop tracking it. For the rejected push, your local branch is missing commits that exist on GitHub.',
            ),
          },
          {
            level: 3,
            text: t(
              "Add .env to .gitignore, remove .env from the index while keeping it on disk, then commit. For the rejection, bring GitHub's commits into your branch first, then push again.",
            ),
          },
        ],
        maxHints: 3,
        why: t(
          "Git tracks files you have added, and .gitignore only prevents new files from being added. Removing a file in a new commit does not remove it from history, which is why a pushed secret must be rotated. A push is rejected when it would throw away commits on the remote; integrating them first (pull or fetch and merge/rebase) keeps everyone's work.",
        ),
        toolLevel: 'L1',
        toolNotes: {
          freeAlternative: t('Git (free) and a free GitHub account. Public repositories are free.'),
          safetyRules: GITHUB_SAFETY,
        },
        checkType: 'github',
        checkConfig: {
          rules: [
            { kind: 'repo_exists' },
            { kind: 'file_exists', path: 'server.js' },
            { kind: 'file_exists', path: '.gitignore' },
            { kind: 'file_absent', path: '.env' },
          ],
        },
        solutionMarkers: [
          'git rm --cached .env',
          'git rm --cached',
          'git pull --rebase',
          'echo .env >> .gitignore',
        ],
        estimatedMinutes: 45,
      },
    ],
  },

  // ───────────────────────── Project 2 ─────────────────────────
  {
    title: t('Ship it in a container'),
    goal: t(
      'Run the app the same way on any machine by packaging it with Docker, then run it next to other services with Docker Compose.',
    ),
    steps: [
      {
        title: t('Run the app on your laptop'),
        task: t(
          'Start the app with node server.js and open http://localhost:3000/health in your browser or with curl. When it works, submit the exact command you used and the JSON it returned.',
        ),
        plantedProblems: [
          {
            title: t('The app crashes immediately'),
            symptom: t('node server.js stops with: Error: APP_NAME is not set'),
            realWorldContext: t(
              'Apps read settings from environment variables. A missing variable is one of the most common reasons a deployment crashes on start.',
            ),
          },
          {
            title: t('The port is already taken'),
            symptom: t(
              'The app fails with: Error: listen EADDRINUSE: address already in use 127.0.0.1:3000',
            ),
            realWorldContext: t(
              'Two programs cannot listen on the same port. Old processes, other dev servers and Docker containers often hold ports you forgot about.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t(
              'The crash message names exactly what is missing. Where does the app read it from?',
            ),
          },
          {
            level: 2,
            text: t(
              'Node does not read .env files by itself. The variable has to be present in the environment of the process you start. For EADDRINUSE, find what is using the port or choose another one.',
            ),
          },
          {
            level: 3,
            text: t(
              'Set APP_NAME in the same command that starts the app (or export it first). The app also reads PORT, so you can start it on a free port instead of 3000.',
            ),
          },
        ],
        maxHints: 3,
        why: t(
          'A process gets a copy of its parent\'s environment when it starts. Settings like APP_NAME and PORT are passed this way so the same code can run in different places without changes ("12-factor" configuration). A port can be bound by only one process on the same address, which is why EADDRINUSE appears.',
        ),
        toolLevel: 'L1',
        toolNotes: { freeAlternative: t('Node.js LTS and curl, both free.') },
        checkType: 'evidence',
        checkConfig: {
          reviewer: 'peer',
          prompt: t(
            'Paste the command you used to start the app and the output of curl http://localhost:<port>/health.',
          ),
          rubric: [
            t('The health response is JSON with "status":"ok"'),
            t('APP_NAME was provided through the environment, not by editing server.js'),
          ],
          acceptsFile: false,
        },
        solutionMarkers: ['APP_NAME=first-app node server.js', 'export APP_NAME', 'PORT=3001'],
        estimatedMinutes: 25,
      },
      {
        title: t('Package the app with Docker'),
        task: t(
          'Write a Dockerfile that builds an image for the app (use an official Node.js LTS slim image). Build it, run it with port 3000 published to your machine, and make http://localhost:3000/health respond from inside the container. Add a .dockerignore. Commit both files to your repository.',
        ),
        plantedProblems: [
          {
            title: t('The container runs but you cannot reach it'),
            symptom: t(
              'docker logs shows "listening on 127.0.0.1:3000", yet curl http://localhost:3000/health fails with "Connection reset" or "Empty reply from server".',
            ),
            realWorldContext: t(
              'Inside a container, 127.0.0.1 means "this container only". Apps that listen on localhost work on laptops and break in containers and Kubernetes.',
            ),
          },
          {
            title: t('The build is slow and the image is huge'),
            symptom: t(
              'docker build sends hundreds of megabytes of "build context", or copies node_modules built for a different operating system.',
            ),
            realWorldContext: t(
              'Without a .dockerignore, Docker copies everything in the folder, including dependencies, logs and secrets like .env, into the build.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t(
              'Look at the address the app says it is listening on. Who can reach that address?',
            ),
          },
          {
            level: 2,
            text: t(
              'The app reads its listening address from an environment variable. Inside a container it must listen on all interfaces, not just loopback. For the build, Docker has a file that works like .gitignore.',
            ),
          },
          {
            level: 3,
            text: t(
              'Set the HOST variable for the container to the "all interfaces" address, either in the Dockerfile or when you run it. List node_modules and .env in .dockerignore.',
            ),
          },
        ],
        maxHints: 3,
        why: t(
          "Each container has its own network namespace with its own loopback interface. Docker's port publishing forwards traffic to the container's external interface, so an app bound to 127.0.0.1 never receives it. Binding to 0.0.0.0 accepts connections on every interface. The build context is everything sent to the Docker engine; .dockerignore keeps it small, fast and free of secrets.",
        ),
        toolLevel: 'L1',
        toolNotes: {
          freeAlternative: t(
            'Docker Desktop (check the current licence terms for your use) or Docker Engine / Podman on Linux, which are free.',
          ),
        },
        checkType: 'github',
        checkConfig: {
          rules: [
            { kind: 'file_exists', path: 'Dockerfile' },
            { kind: 'file_exists', path: '.dockerignore' },
            { kind: 'file_absent', path: '.env' },
          ],
        },
        solutionMarkers: ['HOST=0.0.0.0', 'ENV HOST=0.0.0.0', '-e HOST=0.0.0.0'],
        estimatedMinutes: 60,
      },
      {
        title: t('Run the app behind a proxy with Docker Compose'),
        task: t(
          'Write a docker-compose.yml with two services: "app" (built from your Dockerfile) and "proxy" (the official nginx image) that forwards requests from port 8080 on your machine to the app. Put the nginx config in nginx/default.conf. docker compose up must make http://localhost:8080/health return the app\'s JSON. Commit the files.',
        ),
        plantedProblems: [
          {
            title: t('nginx returns 502 Bad Gateway'),
            symptom: t(
              'http://localhost:8080/health shows "502 Bad Gateway", and the proxy logs say "connect() failed (111: Connection refused) while connecting to upstream".',
            ),
            realWorldContext: t(
              'Each Compose service is a separate container. Pointing one service at "localhost" to reach another is one of the most common Docker mistakes.',
            ),
          },
          {
            title: t('The app container keeps exiting'),
            symptom: t(
              'docker compose ps shows the app as "Exited (1)" and its logs say "Error: APP_NAME is not set".',
            ),
            realWorldContext: t(
              'Variables from your shell or .env file are not automatically passed into containers. Missing configuration is the top reason containers crash in staging.',
            ),
          },
        ],
        hints: [
          { level: 1, text: t('From inside the proxy container, what does "localhost" refer to?') },
          {
            level: 2,
            text: t(
              'Compose puts services on a shared network where each service can be reached by a name. The app container also needs its environment variables declared for it.',
            ),
          },
          {
            level: 3,
            text: t(
              "Change the upstream address in nginx/default.conf to use the app service's name and the port it listens on. Give the app service its APP_NAME (and HOST) through the environment or env_file setting in docker-compose.yml.",
            ),
          },
        ],
        maxHints: 3,
        why: t(
          'Docker Compose creates a private network and a DNS name for each service, so containers find each other by service name. "localhost" always means the current container. Compose passes only the variables you declare for a service, which keeps configuration explicit and repeatable.',
        ),
        toolLevel: 'L1',
        toolNotes: {
          freeAlternative: t(
            'Docker Compose (bundled with Docker Desktop and Docker Engine) and the official nginx image.',
          ),
        },
        checkType: 'github',
        checkConfig: {
          rules: [
            { kind: 'file_exists', path: 'docker-compose.yml' },
            { kind: 'file_exists', path: 'nginx/default.conf' },
          ],
        },
        solutionMarkers: ['proxy_pass http://app:3000', 'http://app:3000', 'env_file: .env'],
        estimatedMinutes: 60,
      },
    ],
  },

  // ───────────────────────── Project 3 ─────────────────────────
  {
    title: t('Automate and go live'),
    goal: t(
      'Let a pipeline check every change automatically, then put the app on a public URL that anyone can open.',
    ),
    steps: [
      {
        title: t('Build and test automatically with GitHub Actions'),
        task: t(
          'Add a workflow at .github/workflows/ci.yml that runs on every push. It must build your Docker image, start a container from it, and call /health to prove the app starts. Push and make the workflow pass (green tick) on GitHub.',
        ),
        plantedProblems: [
          {
            title: t('GitHub says the workflow file is invalid'),
            symptom: t(
              'The Actions tab shows "Invalid workflow file" with an error like "You have an error in your yaml syntax on line 12".',
            ),
            realWorldContext: t(
              'YAML depends on indentation. One misplaced space breaks a pipeline, and copy-pasting from web pages often mixes tabs and spaces.',
            ),
          },
          {
            title: t('The smoke test fails even though the app works locally'),
            symptom: t(
              'The curl step fails with "Connection refused", or the container exits with "APP_NAME is not set".',
            ),
            realWorldContext: t(
              'CI machines start from nothing: no .env file, no running services. Tests that pass on a laptop often fail in CI because of a hidden local setting or a race with startup time.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t(
              'Open the failed run and read the first error, not the last one. Is it about the file itself or about a step?',
            ),
          },
          {
            level: 2,
            text: t(
              'For YAML, check that keys at the same level line up exactly and that you used spaces only. For the smoke test, think about what the container needs to start and how long it takes to be ready.',
            ),
          },
          {
            level: 3,
            text: t(
              'Pass APP_NAME (and HOST) to docker run in the workflow, and make the health check wait or retry for a few seconds before failing.',
            ),
          },
        ],
        maxHints: 3,
        why: t(
          'Continuous Integration runs the same checks on a clean machine for every change, so problems are caught before they reach users. Because the machine is clean, a pipeline exposes every hidden assumption: missing configuration, timing, files that only exist on your laptop. A smoke test proves the artifact you will deploy actually starts.',
        ),
        toolLevel: 'L2',
        toolNotes: {
          freeAlternative: t(
            'GitHub Actions on a public repository (free minutes are included; check current terms).',
          ),
          paidEquivalent: t(
            'The same ideas apply to GitLab CI, Jenkins, CircleCI and Azure DevOps Pipelines used by many companies.',
          ),
        },
        checkType: 'github',
        checkConfig: {
          rules: [{ kind: 'workflow_passed', workflowFile: '.github/workflows/ci.yml' }],
        },
        solutionMarkers: ['-e APP_NAME=', 'curl --retry', 'sleep 5'],
        estimatedMinutes: 60,
      },
      {
        title: t('Put the app on a public URL'),
        task: t(
          'Run your container somewhere the internet can reach and submit the public URL. Choose one path: (A) no account and no card: run it on your laptop and expose it with a Cloudflare quick tunnel; (B) GitHub account only: run it in GitHub Codespaces and make the forwarded port public; (C) a free-tier cloud VM on your own account (usually needs a card). The URL check calls <your URL>/health and expects {"status":"ok"}.',
        ),
        plantedProblems: [
          {
            title: t('The app is running but the URL times out'),
            symptom: t(
              'On the VM, curl localhost:3000/health works, but opening the public address in a browser spins until it times out (or the Codespaces port shows a sign-in page).',
            ),
            realWorldContext: t(
              'Cloud machines block incoming traffic by default. Forgetting a firewall rule, a security group, or port visibility is the most common first-deployment problem.',
            ),
          },
          {
            title: t('The app disappears when you close the terminal'),
            symptom: t(
              'The URL works while your SSH session is open and stops working after you disconnect or after the machine restarts.',
            ),
            realWorldContext: t(
              'Processes started from an interactive session end with it. Production services are run by a supervisor (Docker restart policy, systemd) so they survive logouts and reboots.',
            ),
          },
        ],
        hints: [
          {
            level: 1,
            text: t(
              'Test from the inside out: does it work on the machine itself, then from the internet? Where does it stop working?',
            ),
          },
          {
            level: 2,
            text: t(
              'Between the internet and your app there is usually a firewall or a visibility setting you control. Separately, think about what keeps your container running when nobody is logged in.',
            ),
          },
          {
            level: 3,
            text: t(
              'Allow inbound traffic to the published port (or make the Codespaces port public). Start the container detached with a restart policy so Docker brings it back after logout or reboot.',
            ),
          },
        ],
        maxHints: 3,
        why: t(
          "A request from the internet passes several layers: DNS or tunnel, the provider's firewall, the machine's firewall, Docker's port mapping, and finally your app's listening address. Debugging from the inside out finds the broken layer quickly. Long-running services need a supervisor; Docker's restart policies and systemd restart processes when they exit or when the machine reboots.",
        ),
        toolLevel: 'L3',
        aiMode: 'hints_only',
        toolNotes: {
          safetyRules: [
            t(
              'Use your own account only, and set a billing alert or budget before creating anything.',
            ),
            t('Never paste cloud keys or passwords into chat, code or screenshots.'),
            t('Delete the VM and any public IPs when you finish this step.'),
            t('Open only the port you need (not "all traffic from anywhere").'),
          ],
          noCardOption: t(
            'No card needed: Path A (Cloudflare quick tunnel from your laptop: no account, temporary URL, only works while your laptop runs the container) or Path B (GitHub Codespaces with a public forwarded port: GitHub account only, free monthly hours; check current terms). Free-tier VMs (Path C) usually ask for a card.',
          ),
          freeAlternative: t('Cloudflare quick tunnel or GitHub Codespaces.'),
          paidEquivalent: t('A VM on any cloud provider, or a managed container service.'),
        },
        checkType: 'url',
        checkConfig: {
          expectStatus: 200,
          expectBodyContains: '"status":"ok"',
          pathHint: '/health',
        },
        solutionMarkers: [
          '--restart unless-stopped',
          '--restart always',
          'cloudflared tunnel --url',
        ],
        estimatedMinutes: 90,
      },
    ],
  },

  // ───────────────────────── Project 4 ─────────────────────────
  {
    title: t('Prove it on your own'),
    goal: t(
      'Show, without AI help, that you can find and fix a broken deployment setup by yourself.',
    ),
    steps: [
      {
        title: t('Fix a broken setup (no AI)'),
        task: t(
          'You will receive a small repository whose app does not start in Docker Compose and whose CI pipeline fails. There are three faults of the kinds you met in this track. Find and fix them on your own within the time limit, then push your fixes. The AI mentor and hints are switched off for this step.',
        ),
        plantedProblems: [
          {
            title: t('The stack does not come up'),
            symptom: t(
              'docker compose up leaves one service exiting and the proxy returning errors.',
            ),
            realWorldContext: t(
              'On-call engineers fix setups they did not write, under time pressure, without anyone to ask.',
            ),
          },
          {
            title: t('The pipeline is red'),
            symptom: t('The CI run fails before or during the smoke test.'),
            realWorldContext: t(
              'A failing pipeline blocks the whole team until someone reads the logs and fixes the cause.',
            ),
          },
        ],
        hints: [],
        maxHints: 0,
        aiMode: 'no_ai',
        why: t(
          'Being able to debug without help is the real skill this track teaches. Reading errors carefully, testing from the inside out and checking one layer at a time works on any stack, not just this one.',
        ),
        toolLevel: 'L1',
        toolNotes: { freeAlternative: t('Same free tools as the rest of the track.') },
        checkType: 'no_ai_test',
        checkConfig: { assessmentKey: 'deploy-fix-broken-setup', timeLimitMinutes: 45 },
        solutionMarkers: [],
        estimatedMinutes: 45,
      },
    ],
  },
];
