{{/* Names, labels, and the parts web and worker pods share. */}}

{{- define "vantage.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 50 | trimSuffix "-" -}}
{{- else if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 50 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 50 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "vantage.labels" -}}
app.kubernetes.io/name: vantage
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "vantage.selector" -}}
app.kubernetes.io/name: vantage
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "vantage.image" -}}
{{- printf "%s:%s" .Values.image.repository (default (printf "v%s" .Chart.AppVersion) .Values.image.tag) -}}
{{- end -}}

{{- define "vantage.serviceAccount" -}}
{{- if .Values.serviceAccount.create -}}{{ default (include "vantage.fullname" .) .Values.serviceAccount.name }}{{- else -}}{{ default "default" .Values.serviceAccount.name }}{{- end -}}
{{- end -}}

{{/* The Secret holding SESSION_SECRET and SECRETS_KEY (and the rest the operator provides). */}}
{{- define "vantage.secretName" -}}
{{- if and (not .Values.secrets.existingSecret) (not .Values.secrets.generate) -}}
{{- fail "set secrets.existingSecret to a Secret with SESSION_SECRET and SECRETS_KEY (see values.yaml), or secrets.generate=true with helm install" -}}
{{- end -}}
{{- default (printf "%s-secrets" (include "vantage.fullname" .)) .Values.secrets.existingSecret -}}
{{- end -}}

{{- define "vantage.dbCluster" -}}
{{- printf "%s-db" (include "vantage.fullname" .) -}}
{{- end -}}

{{- define "vantage.claim" -}}
{{- default (printf "%s-files" (include "vantage.fullname" .)) .Values.storage.fs.existingClaim -}}
{{- end -}}

{{/* Settings the chart owns, then the database addresses. */}}
{{- define "vantage.env" -}}
- name: PUBLIC_URL
  value: {{ .Values.publicUrl | quote }}
{{- with .Values.workloadIdentity.clientId }}
- name: AZURE_CLIENT_ID
  value: {{ . | quote }}
- name: AZURE_TENANT_ID
  value: {{ required "workloadIdentity.tenantId is required with workloadIdentity.clientId" $.Values.workloadIdentity.tenantId | quote }}
- name: AZURE_FEDERATED_TOKEN_FILE
  value: /var/run/secrets/azure/tokens/azure-identity-token
{{- end }}
{{- if .Values.worker.lanes }}
- name: WORKER_LANES
  value: {{ include "vantage.lanesJson" . | quote }}
{{- end }}
- name: AUTH_MODE
  value: {{ .Values.auth.mode | quote }}
{{- if eq .Values.auth.mode "oidc" }}
- name: OIDC_ISSUER
  value: {{ required "auth.oidc.issuer is required with auth.mode oidc" .Values.auth.oidc.issuer | quote }}
- name: OIDC_CLIENT_ID
  value: {{ required "auth.oidc.clientId is required with auth.mode oidc" .Values.auth.oidc.clientId | quote }}
- name: OIDC_GROUPS_CLAIM
  value: {{ .Values.auth.oidc.groupsClaim | quote }}
{{- with .Values.auth.oidc.clientAssertionFile }}
- name: OIDC_CLIENT_ASSERTION_FILE
  value: {{ . | quote }}
{{- end }}
{{- with .Values.auth.oidc.apiScope }}
- name: OIDC_API_SCOPE
  value: {{ . | quote }}
{{- end }}
{{- with .Values.auth.oidc.apiAudience }}
- name: OIDC_API_AUDIENCE
  value: {{ . | quote }}
{{- end }}
{{- end }}
{{- if .Values.renderer.enabled }}
- name: SLIDE_RENDERER_URL
  value: {{ printf "http://%s-renderer:8080" (include "vantage.fullname" .) | quote }}
{{- end }}
{{- with .Values.dispatch.url }}
- name: DISPATCH_URL
  value: {{ . | quote }}
{{- end }}
{{- with .Values.dispatch.tokenSecret.name }}
- name: DISPATCH_TOKEN
  valueFrom: { secretKeyRef: { name: {{ . }}, key: {{ $.Values.dispatch.tokenSecret.key }} } }
{{- end }}
- name: SIGN_IN_GROUPS
  value: {{ join "," .Values.auth.signInGroups | quote }}
{{- with .Values.auth.proxyPhotoUrl }}
- name: PROXY_PHOTO_URL
  value: {{ . | quote }}
{{- end }}
- name: TEAM_WORKSPACES
  value: {{ .Values.governance.teamWorkspaces | quote }}
- name: PUBLICATION_APPROVAL
  value: {{ .Values.governance.publicationApproval | quote }}
- name: CONNECTOR_APPROVAL
  value: {{ .Values.governance.connectorApproval | default false | quote }}
- name: GUEST_LINKS
  value: {{ .Values.governance.guestLinks | quote }}
- name: BLOB_DRIVER
  value: {{ .Values.storage.driver | quote }}
{{- if eq .Values.storage.driver "fs" }}
- name: BLOB_PATH
  value: /data/blobs
{{- else if eq .Values.storage.driver "azure" }}
- name: AZURE_BLOB_URL
  value: {{ required "storage.azure.containerUrl is required with storage.driver azure" .Values.storage.azure.containerUrl | quote }}
{{- else }}
{{- fail "storage.driver must be fs or azure" }}
{{- end }}
- name: DB_POOL
  value: {{ .Values.database.pool | quote }}
- name: DB_CORES
  value: {{ .Values.database.cores | quote }}
- name: DB_PROCESSES
  value: {{ include "vantage.processes" . | quote }}
- name: DB_STATEMENT_LIMITS
  value: {{ .Values.database.statementLimits | quote }}
- name: DB_WAIT_LIMITS
  value: {{ .Values.database.waitLimits | quote }}
- name: WORKER_EMBEDDED
  value: "false"
- name: SPROUT_EMBEDDED
  value: "false"
- name: SPROUT_PERSON_SESSIONS
  value: {{ .Values.engine.personSessions | int | quote }}
- name: SPROUT_HOSTED_PER_PERSON
  value: {{ .Values.engine.hostedPerPerson | int | quote }}
- name: SPROUT_TURN_STEPS
  value: {{ .Values.engine.turn.steps | int | quote }}
- name: SPROUT_TURN_USD
  value: {{ .Values.engine.turn.usd | quote }}
{{- with .Values.ai.baseUrl }}
- name: AI_BASE_URL
  value: {{ . | quote }}
- name: AI_KEY_HEADER
  value: {{ $.Values.ai.keyHeader | quote }}
{{- if eq $.Values.ai.keyKind "key" }}
- name: AI_MODEL
  value: {{ required "ai.model is required with ai.baseUrl" $.Values.ai.model | quote }}
{{- end }}
{{- end }}
{{- with .Values.ai.model }}
{{- if ne $.Values.ai.keyKind "key" }}
- name: AI_MODEL
  value: {{ . | quote }}
{{- end }}
{{- end }}
{{- if hasKey .Values.ai "dailyTokens" }}
{{- fail "ai.dailyTokens is gone: limits are counted in US dollars. Set ai.dailyUsd in its place" }}
{{- end }}
{{- if or .Values.ai.baseUrl .Values.ai.keySecret.name }}
- name: AI_KEY_KIND
  value: {{ .Values.ai.keyKind | quote }}
- name: AI_DAILY_USD
  value: {{ .Values.ai.dailyUsd | quote }}
{{- with .Values.ai.prices }}
- name: AI_PRICES
  value: {{ toJson . | quote }}
{{- end }}
{{- end }}
{{- with .Values.ai.keySecret.name }}
- name: AI_KEY_FILE
  value: /var/run/vantage/ai-key/{{ $.Values.ai.keySecret.key }}
{{- end }}
{{- with .Values.agents }}
- name: AGENT_SETUP
  value: {{ toJson . | quote }}
{{- end }}
{{- range $k, $v := .Values.config }}
- name: {{ $k }}
  value: {{ $v | quote }}
{{- end }}
{{- range $k, $v := .Values.otel }}
- name: {{ $k }}
  value: {{ $v | quote }}
{{- end }}
{{- if eq .Values.database.mode "cnpg" }}
{{- $cluster := include "vantage.dbCluster" . }}
- name: DATABASE_URL
  valueFrom: { secretKeyRef: { name: {{ $cluster }}-app, key: uri } }
{{- if and .Values.database.cnpg.readReplicas (gt (int .Values.database.cnpg.instances) 1) }}
- name: DB_USER
  valueFrom: { secretKeyRef: { name: {{ $cluster }}-app, key: username } }
- name: DB_PASSWORD
  valueFrom: { secretKeyRef: { name: {{ $cluster }}-app, key: password } }
- name: DATABASE_READ_URL
  value: postgresql://$(DB_USER):$(DB_PASSWORD)@{{ $cluster }}-r:5432/{{ .Values.database.cnpg.database }}
{{- end }}
{{- else if eq .Values.database.mode "external" }}
{{- with .Values.database.external.url }}
- name: DATABASE_URL
  value: {{ . | quote }}
{{- end }}
{{- else }}
{{- fail "database.mode must be cnpg or external" }}
{{- end }}
{{- if eq .Values.database.auth "azure" }}
{{- if ne .Values.database.mode "external" }}
{{- fail "database.auth azure needs database.mode external" }}
{{- end }}
- name: DATABASE_AUTH
  value: azure
{{- else if ne .Values.database.auth "password" }}
{{- fail "database.auth must be password or azure" }}
{{- end }}
{{- end -}}

{{- define "vantage.envFrom" -}}
- secretRef:
    name: {{ include "vantage.secretName" . }}
{{- end -}}

{{- define "vantage.volumes" -}}
{{- if eq .Values.storage.driver "fs" }}
- name: files
  persistentVolumeClaim:
    claimName: {{ include "vantage.claim" . }}
{{- end }}
- name: tmp
  emptyDir: {}
{{- if .Values.workloadIdentity.clientId }}
- name: azure-identity-token
  projected:
    sources:
      - serviceAccountToken:
          audience: {{ .Values.workloadIdentity.audience | quote }}
          expirationSeconds: 3600
          path: azure-identity-token
{{- end }}
{{- with .Values.ai.keySecret.name }}
- name: ai-key
  secret:
    secretName: {{ . }}
    items:
      - key: {{ $.Values.ai.keySecret.key }}
        path: {{ $.Values.ai.keySecret.key }}
{{- end }}
{{- end -}}

{{- define "vantage.mounts" -}}
{{- if eq .Values.storage.driver "fs" }}
- name: files
  mountPath: /data/blobs
{{- end }}
- name: tmp
  mountPath: /tmp
{{- if .Values.workloadIdentity.clientId }}
- name: azure-identity-token
  mountPath: /var/run/secrets/azure/tokens
  readOnly: true
{{- end }}
{{- if .Values.ai.keySecret.name }}
- name: ai-key
  mountPath: /var/run/vantage/ai-key
  readOnly: true
{{- end }}
{{- end -}}

{{/*
Migrations run in every pod before it starts. A lock in the database lets
one apply them and the rest find them done, so pods may start in any order
and an upgrade needs no separate job. A migration must keep the previous
release working, because its pods serve until the rollout replaces them.
*/}}
{{- define "vantage.migrate" -}}
- name: migrate
  image: {{ include "vantage.image" . }}
  imagePullPolicy: {{ .Values.image.pullPolicy }}
  args: ["migrate"]
  env:
    {{- include "vantage.env" . | nindent 4 }}
  envFrom:
    {{- include "vantage.envFrom" . | nindent 4 }}
  securityContext:
    {{- toYaml .Values.securityContext | nindent 4 }}
  resources:
    requests: { cpu: 50m, memory: 128Mi }
    limits: { memory: 512Mi }
  volumeMounts:
    {{- include "vantage.mounts" . | nindent 4 }}
{{- end -}}

{{/*
Whether Sprout's engine deploys (VAN-5033): the hub has a model credential,
so Sprout can run, and the engine has pods. Empty when not.
*/}}
{{- define "vantage.engine" -}}
{{- if and (or .Values.ai.baseUrl .Values.ai.keySecret.name) (gt (int .Values.engine.replicas) 0) }}true{{ end }}
{{- end -}}


{{/* Spread a tier across nodes, so one node going down never takes all of it. */}}
{{- define "vantage.spread" -}}
topologySpreadConstraints:
  - maxSkew: 1
    topologyKey: kubernetes.io/hostname
    whenUnsatisfiable: ScheduleAnyway
    labelSelector:
      matchLabels:
        {{- include "vantage.selector" . | nindent 8 }}
{{- end -}}

{{/*
How a lane scales (VAN-4002), as YAML: mode (fixed, cpu, or keda), replicas
for fixed, min and max for the others, cpuPercent for cpu, and waitSeconds
for keda. Takes root and lane. The lane that draws pictures never scales
below one pod.
*/}}
{{- define "vantage.laneScaling" -}}
{{- $w := .root.Values.worker }}
{{- $s := .lane.scaling | default dict }}
{{- $mode := $s.mode | default "fixed" }}
{{- if not (has $mode (list "fixed" "cpu" "keda")) }}
{{- fail (printf "worker.lanes %s: scaling.mode is fixed, cpu, or keda" .lane.name) }}
{{- end }}
{{- $min := int (default 1 $s.min) }}
{{- if and (hasKey $s "min") (eq (int $s.min) 0) }}{{ $min = 0 }}{{ end }}
{{- $replicas := int (default (default $w.replicas .lane.replicas) $s.replicas) }}
{{- if and (has "render" .lane.kinds) (or (and (ne $mode "fixed") (lt $min 1)) (and (eq $mode "fixed") (lt $replicas 1))) }}
{{- fail (printf "worker.lanes %s draws pictures, so it never scales below one pod" .lane.name) }}
{{- end }}
mode: {{ $mode }}
replicas: {{ $replicas }}
min: {{ $min }}
max: {{ int (default (max $min 4) $s.max) }}
cpuPercent: {{ int (default 70 $s.cpuPercent) }}
waitSeconds: {{ int (default 10 $s.waitSeconds) }}
{{- end -}}

{{/* The lanes as the hub reads them, WORKER_LANES: each its name, kinds, and slots. */}}
{{- define "vantage.lanesJson" -}}
{{- $out := list }}
{{- range .Values.worker.lanes }}
{{- $out = append $out (dict "name" .name "kinds" .kinds "slots" (int (default $.Values.worker.concurrency .concurrency))) }}
{{- end }}
{{- toJson $out }}
{{- end -}}

{{/* Not empty when any lane scales with KEDA. */}}
{{- define "vantage.kedaLanes" -}}
{{- range .Values.worker.lanes }}{{ if eq ((.scaling | default dict).mode | default "fixed") "keda" }}keda{{ end }}{{ end }}
{{- end -}}

{{/* The most pods of each role the hub runs, DB_PROCESSES: each pod's share of the database is sized for them all. */}}
{{- define "vantage.processes" -}}
{{- $web := ternary .Values.web.autoscaling.maxReplicas .Values.web.replicas .Values.web.autoscaling.enabled }}
{{- $worker := 0 }}
{{- if .Values.worker.lanes }}
{{- range .Values.worker.lanes }}
{{- $s := include "vantage.laneScaling" (dict "root" $ "lane" .) | fromYaml }}
{{- $worker = add $worker (ternary $s.replicas $s.max (eq $s.mode "fixed")) }}
{{- end }}
{{- else }}
{{- $worker = ternary .Values.worker.autoscaling.maxReplicas .Values.worker.replicas .Values.worker.autoscaling.enabled }}
{{- end }}
{{- $engine := ternary .Values.engine.replicas 0 (eq (include "vantage.engine" .) "true") }}
{{- printf "web=%d,worker=%d,engine=%d" (int $web) (int $worker) (int $engine) }}
{{- end -}}
