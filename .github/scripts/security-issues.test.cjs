'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { collectProblems, syncIssues, reportFailures } = require('./security-issues.cjs');

const repo = { owner: 'example', repo: 'pfe' };
const bot = { login: 'github-actions[bot]' };
const osvStep = 'Auditer tous les fichiers de verrouillage';
const imageJob = 'Image Docker (Hadolint, Syft, Grype)';
const imageStep = "Vulnérabilités de l'image (système et Python)";
const hadolintStep = 'Bonnes pratiques du Dockerfile (utilisateur root, etc.)';
const run = {
  id: 100, attempt: 1, branch: 'main', sha: 'a'.repeat(40),
  url: 'https://github.com/example/pfe/actions/runs/100/attempts/1',
};
const context = {
  repo, ref: 'refs/heads/main', eventName: 'push', runId: run.id, sha: run.sha,
};

function failedJob(name = 'Dépendances (OSV-Scanner)', step = osvStep) {
  return { name, conclusion: 'failure', steps: [{ name: step, conclusion: 'failure' }] };
}

function osvReport(id = 'GHSA-vfj7-8cjw-p6xm', lockfiles = ['/src/web/package-lock.json']) {
  return { results: lockfiles.map(path => ({
    source: { path, type: 'lockfile' },
    packages: [{
      package: { name: 'braces', version: '3.0.3', ecosystem: 'npm' },
      vulnerabilities: [{ id }, { id: 'CVE-2026-0001' }],
      groups: [{ ids: ['CVE-2026-0001', id], max_severity: '7.5' }],
    }],
  })) };
}

function fakeGithub(initial = {}) {
  const state = {
    issues: [], comments: [], jobs: [], calls: [], label: true, ...structuredClone(initial),
  };
  const method = (name, fn) => async args => {
    state.calls.push({ name, args: structuredClone(args) });
    return fn(args);
  };
  const issues = {
    getLabel: method('getLabel', () => {
      if (!state.label) throw Object.assign(new Error('Absent'), { status: 404 });
      return { data: { name: 'security' } };
    }),
    createLabel: method('createLabel', () => { state.label = true; }),
    listForRepo: method('listForRepo', () => structuredClone(state.issues)),
    listComments: method('listComments', args =>
      structuredClone(state.comments.filter(comment => comment.issue_number === args.issue_number))),
    create: method('create', args => {
      const issue = {
        number: Math.max(0, ...state.issues.map(item => item.number)) + 1,
        title: args.title, body: args.body, state: 'open', user: bot,
      };
      state.issues.push(issue);
      return { data: structuredClone(issue) };
    }),
    update: method('update', args => {
      const issue = state.issues.find(item => item.number === args.issue_number);
      Object.assign(issue, { body: args.body, state: args.state });
      return { data: structuredClone(issue) };
    }),
    createComment: method('createComment', args => {
      state.comments.push({ ...args, user: bot });
      return { data: {} };
    }),
  };
  const github = {
    rest: {
      issues,
      actions: {
        listJobsForWorkflowRunAttempt: method('jobs', () => structuredClone(state.jobs)),
      },
    },
    paginate: (endpoint, args) => endpoint(args),
  };
  return { github, state };
}

function findings(report = osvReport()) {
  return collectProblems([failedJob()], () => report);
}

test('un avis OSV crée un seul problème malgré ses alias', () => {
  const problems = findings();
  assert.equal(problems.length, 1);
  assert.match(problems[0].title, /braces.*GHSA-vfj7-8cjw-p6xm/);
  assert.match(problems[0].details[0], /web\/package-lock\.json/);
});

test('un nouvel avis du même paquet reste un problème distinct', () => {
  assert.notEqual(findings()[0].key, findings(osvReport('GHSA-aaaa-bbbb-cccc'))[0].key);
});

test('le même avis dans les verrous du web et du mobile reste un seul problème', () => {
  const problems = findings(osvReport(undefined,
    ['/src/web/package-lock.json', '/src/mobile/package-lock.json']));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].details.length, 2);
  assert.match(problems[0].details.join('\n'), /web\//);
  assert.match(problems[0].details.join('\n'), /mobile\//);
});

test('Grype distingue les CVE et paquets, sans dupliquer les versions', () => {
  const match = (name, id, severity, version, fix = { state: 'fixed', versions: ['1.2'] }) =>
    ({ vulnerability: { id, severity, fix }, artifact: { name, version, type: 'deb' } });
  const report = { matches: [
    match('libexample', 'CVE-2026-10001', 'High', '1.0'),
    match('libexample', 'CVE-2026-10002', 'Critical', '1.0'),
    match('autre', 'CVE-2026-10001', 'High', '1.0'),
    match('sans-correctif', 'CVE-2026-10003', 'High', '1.0', { state: 'not-fixed', versions: [] }),
    match('mineur', 'CVE-2026-10004', 'Medium', '1.0'),
    match('libexample', 'CVE-2026-10001', 'High', '1.1'),
  ] };
  const problems = collectProblems([failedJob(imageJob, imageStep)], () => report);
  assert.equal(problems.length, 3);
  assert.equal(problems[0].details.length, 2);
});

test('les écarts Hadolint sont signalés au seuil bloquant', () => {
  const report = [
    { code: 'DL3002', level: 'warning', file: 'backend/Dockerfile', line: 40,
      message: 'Last USER should not be root' },
    { code: 'DL3066', level: 'info', file: 'backend/Dockerfile', line: 41, message: 'Info' },
    { code: 'DL3059', level: 'style', file: 'backend/Dockerfile', line: 3, message: 'Style' },
  ];
  const problems = collectProblems([failedJob(imageJob, hadolintStep)], () => report);
  assert.equal(problems.length, 1);
  assert.match(problems[0].title, /backend\/Dockerfile — DL3002/);
});

for (const [reason, reader] of [
  ['absent', () => { throw new Error('ENOENT'); }],
  ['invalide', () => JSON.parse('{')],
  ['inexploitable', () => ({ error: { message: 'ne pas publier ce texte du registre' } })],
]) {
  test('un rapport ' + reason + ' conserve un signalement du contrôle', () => {
    const problems = collectProblems([failedJob()], reader);
    assert.equal(problems.length, 1);
    assert.match(problems[0].title, /^\[CI\]/);
    assert.doesNotMatch(problems[0].details.join('\n'), /ne pas publier/);
  });
}

test('les échecs de lint et de compilation restent séparés et les succès sont ignorés', () => {
  const problems = collectProblems([
    failedJob('Qualité et dépendances web', 'Qualité du code'),
    failedJob('Qualité et dépendances web', 'Compiler'),
    { name: 'Autre', conclusion: 'success' },
    { name: 'DAST', conclusion: 'skipped' },
    failedJob('Ticket de sécurité', 'Reporter'),
  ], () => { throw new Error('Aucun rapport attendu'); });
  assert.equal(problems.length, 2);
  assert.notEqual(problems[0].key, problems[1].key);
});

test('un échec sans étape identifiable reste visible', () => {
  const problems = collectProblems([{ name: 'Tests', conclusion: 'failure' }], () => null);
  assert.equal(problems.length, 1);
  assert.match(problems[0].title, /Exécution du job/);
});

test('main puis develop et un nouveau commit partagent une issue, même après renommage', async () => {
  const { github, state } = fakeGithub({ label: false });
  await syncIssues({ github, repo, run, problems: findings() });
  state.issues[0].title = 'Titre choisi par un humain';
  state.issues[0].body += '\n\nNote humaine à conserver.';
  await syncIssues({
    github, repo, run: { ...run, id: 101, branch: 'develop', sha: 'b'.repeat(40) },
    problems: findings(),
  });
  assert.equal(state.issues.length, 1);
  assert.equal(state.comments.length, 1);
  assert.match(state.issues[0].body, /Branches concernées : develop, main/);
  assert.match(state.issues[0].body, /Note humaine à conserver/);
  assert.match(state.comments[0].body, /b{40}/);
  assert.equal(state.calls.filter(call => call.name === 'createLabel').length, 1);
});

test('la reprise de la création ou du commentaire ne produit aucun doublon', async () => {
  const { github, state } = fakeGithub();
  for (const id of [100, 100, 101, 101]) {
    await syncIssues({ github, repo, run: { ...run, id }, problems: findings() });
  }
  assert.equal(state.issues.length, 1);
  assert.equal(state.comments.length, 1);
  await syncIssues({ github, repo, run: { ...run, id: 101, attempt: 2 }, problems: findings() });
  assert.equal(state.comments.length, 2);
});

test('une issue fermée est rouverte si le même problème réapparaît', async () => {
  const { github, state } = fakeGithub();
  await syncIssues({ github, repo, run, problems: findings() });
  state.issues[0].state = 'closed';
  await syncIssues({ github, repo, run: { ...run, id: 102 }, problems: findings() });
  assert.equal(state.issues.length, 1);
  assert.equal(state.issues[0].state, 'open');
  assert.equal(state.comments.length, 1);
  assert.equal(state.calls.find(call => call.name === 'listForRepo').args.state, 'all');
});

test('un échec de lecture des issues interdit de créer une issue à l’aveugle', async () => {
  const { github, state } = fakeGithub();
  github.paginate = async () => { throw new Error('API indisponible'); };
  await assert.rejects(syncIssues({ github, repo, run, problems: findings() }), /indisponible/);
  assert.equal(state.issues.length, 0);
});

test('un marqueur copié par un tiers ne permet pas de détourner le signalement', async () => {
  const { github, state } = fakeGithub();
  await syncIssues({ github, repo, run, problems: findings() });
  state.issues[0].user = { login: 'un-tiers' };
  await syncIssues({ github, repo, run: { ...run, id: 101 }, problems: findings() });
  assert.equal(state.issues.length, 2);
  assert.equal(state.comments.length, 0);
});

test('les valeurs du rapport restent du texte sans HTML ni mention active', () => {
  const report = osvReport();
  report.results[0].packages[0].groups[0].max_severity = '<img src=x> @example\n<!-- faux -->';
  const detail = findings(report)[0].details[0];
  assert.doesNotMatch(detail, /(?<!\\)<img|@example|\n|(?<!\\)<!--/);
  assert.match(detail, /@​example/);
});

test('une PR, une branche de travail ou un dispatch ne peut écrire des issues', async () => {
  for (const overrides of [
    { eventName: 'pull_request' },
    { eventName: 'workflow_dispatch' },
    { ref: 'refs/heads/ci/test' },
    { ref: 'refs/tags/main' },
  ]) {
    const { github, state } = fakeGithub();
    await assert.rejects(reportFailures({
      github, context: { ...context, ...overrides }, reportsDirectory: '.', attempt: 1,
    }), /réservé/);
    assert.equal(state.calls.length, 0);
  }
});

test('la collecte utilise uniquement les jobs et rapports de la tentative courante', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'pfe-ci-issues-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const attempt of [1, 2]) mkdirSync(join(directory, String(attempt)));
  writeFileSync(join(directory, '1', 'osv-scanner.json'),
    JSON.stringify(osvReport('GHSA-aaaa-bbbb-cccc')));
  writeFileSync(join(directory, '2', 'osv-scanner.json'),
    JSON.stringify(osvReport()));
  const { github, state } = fakeGithub({ jobs: [failedJob()] });
  await reportFailures({ github, context, reportsDirectory: directory, attempt: 2 });
  assert.equal(state.issues.length, 1);
  assert.match(state.issues[0].title, /GHSA-vfj7-8cjw-p6xm/);
  assert.match(state.issues[0].body, /\/attempts\/2/);
  assert.equal(state.calls.find(call => call.name === 'jobs').args.attempt_number, 2);
});

test('un scan planifié réutilise les issues des push précédents', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'pfe-ci-schedule-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { github, state } = fakeGithub({ jobs: [failedJob()] });
  await reportFailures({ github, context, reportsDirectory: directory, attempt: 1 });
  await reportFailures({
    github, context: { ...context, eventName: 'schedule', runId: 103 },
    reportsDirectory: directory, attempt: 1,
  });
  assert.equal(state.issues.length, 1);
  assert.equal(state.comments.length, 1);
});
