/**
 * Names of tools and developer words that are not in an everyday English word
 * list. The spelling corrector treats them as correctly spelled, so "sudo" is
 * not turned into "sud" and "etcd" into "etc".
 *
 * The list was written for this project. It cannot be complete: a name that
 * is missing is still safe when it is a compound of known words ("denylist"),
 * has a common prefix ("rerank"), or is short, because the corrector leaves
 * those alone as well. See `Speller.suggest`.
 */
/** Names of tools, languages, products, formats and protocols. Written in lowercase even at the start of a sentence. */
export const TOOL_NAMES: readonly string[] = (
  // Shells, system tools and Unix words
  'sudo su tty pty stdin stdout stderr argv argc env envvar envvars chmod chown chgrp umask mkdir rmdir symlink symlinks ' +
  'hardlink inode inodes mmap malloc calloc realloc memcpy memset fork exec execve syscall syscalls ioctl epoll kqueue ' +
  'systemd systemctl journalctl initd cronjob cronjobs crond launchd launchctl daemonize daemonized ' +
  'bash zsh fish ksh csh tcsh dash posix busybox coreutils grep egrep fgrep ripgrep rg sed awk gawk xargs tee cat tac ' +
  'ls lsof ps pgrep pkill htop iotop strace ltrace dtrace gdb lldb valgrind perf objdump readelf nm ldd ldconfig ' +
  'tar gzip gunzip bzip2 xz zstd unzip zip rsync scp sftp ftp curl wget httpie netcat nc nmap dig nslookup traceroute ' +
  'ping ifconfig ipconfig iptables nftables ufw firewalld selinux apparmor tmux screen vim nvim neovim emacs nano ' +
  'dotfile dotfiles bashrc zshrc vimrc gitconfig gitignore dockerignore npmrc nvmrc editorconfig ' +
  'homebrew brew apt dpkg rpm yum dnf pacman apk snap flatpak nix nixos guix choco chocolatey scoop winget ' +
  'wsl wsl2 powershell pwsh cmd msys mingw cygwin xcode xcodebuild cocoapods ' +
  // Version control and hosting
  'git gitflow gitops github gitlab bitbucket gitea gerrit svn mercurial hg monorepo polyrepo submodule submodules subtree ' +
  'worktree worktrees reflog rebase rebased rebasing squash squashed fixup amend amended unstage unstaged untracked ' +
  'stash stashed upstream downstream changeset changesets codeowners dependabot renovate ' +
  // JavaScript and TypeScript
  'js mjs cjs jsx tsx ts dts tsc tsconfig jsconfig esm commonjs umd iife ecmascript es5 es6 es2015 es2020 es2022 esnext ' +
  'node nodejs deno bun npm npx pnpm yarn corepack nvm fnm volta nodemon pm2 tsx tsup tsdx swc esbuild rollup rolldown ' +
  'webpack vite vitest parcel turbopack turborepo nx lerna rush bazel buck gulp grunt babel terser uglify browserslist ' +
  'eslint tslint prettier biome oxlint stylelint husky commitlint lintstaged jest mocha chai sinon jasmine karma ava ' +
  'cypress playwright puppeteer selenium webdriver storybook chromatic msw nock supertest ' +
  'react reactjs preact solid solidjs svelte sveltekit vue vuejs vuex pinia nuxt angular angularjs rxjs ngrx ' +
  'nextjs next remix astro gatsby eleventy qwik lit alpine htmx stimulus ember backbone jquery lodash underscore ramda ' +
  'redux zustand jotai recoil mobx xstate tanstack swr axios fetch ky got superagent urql apollo relay ' +
  'express expressjs koa fastify hapi nestjs nest hono elysia adonis sails meteor socketio trpc ' +
  'zod yup joi ajv valibot prisma drizzle typeorm sequelize knex kysely mongoose mikroorm ' +
  'tailwind tailwindcss unocss postcss autoprefixer sass scss less stylus emotion mui chakra shadcn radix daisyui ' +
  'antd mantine bootstrap bulma foundation headlessui framer gsap threejs d3 chartjs recharts echarts ' +
  'electron tauri capacitor cordova ionic expo reactnative nativescript ' +
  // Python
  'py pyc pyi pyproject pypi pip pip3 pipx pipenv poetry pdm hatch uv conda mamba miniconda anaconda venv virtualenv ' +
  'pyenv tox nox pytest unittest doctest mypy pyright pyre ruff flake8 pylint pycodestyle isort autopep8 yapf bandit ' +
  'django drf flask fastapi starlette uvicorn gunicorn hypercorn asgi wsgi celery rq dramatiq sqlalchemy alembic ' +
  'pydantic httpx aiohttp asyncio trio anyio numpy scipy pandas polars matplotlib seaborn plotly jupyter ipython ' +
  'notebook notebooks sklearn pytorch torch tensorflow keras jax xgboost lightgbm huggingface langchain llamaindex ' +
  'streamlit gradio dask airflow prefect dagster luigi scrapy beautifulsoup bs4 lxml boto boto3 ' +
  // Other languages and their tools
  'golang gofmt gopls goroutine goroutines gomod cgo gin fiber gorm cobra viper ' +
  'rust rustc rustup cargo clippy rustfmt crate crates tokio axum actix serde rocket wasm wasi wasmtime ' +
  'java jvm jdk jre javac jar jars maven mvn gradle gradlew ant kotlin ktor scala sbt groovy clojure lein spring ' +
  'springboot hibernate jpa jdbc junit testng mockito lombok quarkus micronaut tomcat jetty netty ' +
  'dotnet csharp fsharp nuget msbuild aspnet blazor razor xamarin maui linq efcore ' +
  'php composer laravel symfony artisan eloquent blade phpunit pest wordpress drupal magento ' +
  'ruby rb gem gems bundler rake rails rspec minitest rubocop sidekiq puma unicorn sinatra jekyll erb haml ' +
  'swift swiftui uikit objc kotlin dart flutter pubspec elixir erlang phoenix ecto haskell cabal ghc ocaml zig nim ' +
  'lua luajit perl cpan cpp cxx clang gcc gpp llvm cmake make makefile makefiles ninja meson autoconf automake conan vcpkg ' +
  // Data stores and messaging
  'sql nosql postgres postgresql psql pg pgadmin pgbouncer pgvector mysql mariadb sqlite sqlite3 mssql tsql plsql ' +
  'oracle mongodb mongo mongosh redis valkey memcached cassandra scylla dynamodb couchdb couchbase neo4j arangodb ' +
  'elasticsearch opensearch solr clickhouse duckdb snowflake bigquery redshift databricks cockroachdb tidb planetscale ' +
  'supabase firebase firestore pocketbase appwrite hasura kafka rabbitmq nats pulsar sqs sns kinesis pubsub mqtt amqp ' +
  'zeromq etcd consul zookeeper vault minio ceph ' +
  'upsert upserts sharding sharded shard shards replica replicas failover rollback rollbacks savepoint ' +
  // Cloud and operations
  'aws gcp azure oci digitalocean linode heroku vercel netlify cloudflare fastly akamai render railway flyio ' +
  'ec2 s3 rds iam vpc eks ecs ecr lambda fargate cloudfront cloudwatch cloudformation cdk sam route53 alb elb nlb ' +
  'gke aks gcs gcr docker dockerfile dockerfiles dockerhub podman buildah containerd runc buildkit buildx compose ' +
  'kubernetes k8s k3s kubectl kubelet kubeadm minikube kind helm kustomize istio envoy linkerd traefik nginx apache ' +
  'httpd caddy haproxy varnish terraform tofu opentofu pulumi ansible chef puppet salt packer vagrant ' +
  'jenkins circleci travis teamcity drone argocd flux tekton spinnaker ghcr ' +
  'prometheus grafana loki tempo jaeger zipkin otel opentelemetry datadog sentry newrelic splunk kibana logstash ' +
  'fluentd fluentbit statsd pagerduty opsgenie ' +
  'pod pods daemonset statefulset configmap configmaps ingress kubeconfig namespace namespaces autoscaler autoscaling ' +
  'loadbalancer healthcheck healthchecks liveness readiness procfile dockerize dockerized containerize containerized ' +
  // Protocols, formats and security
  'http https http2 http3 quic tcp udp ip ipv4 ipv6 dns dhcp tls ssl ssh sftp smtp imap pop3 ldap ldaps saml oidc ' +
  'oauth oauth2 pkce jwt jwts jwk jwks jws jwe hmac sha sha1 sha256 sha512 md5 bcrypt scrypt argon2 aes rsa ecdsa ' +
  'ed25519 pem der pkcs csr cert certs mtls hsts csp cors csrf xsrf xss ssrf sqli rce cve cwe owasp totp hotp mfa ' +
  '2fa sso rbac abac acl acls cidr nat vpn vlan mac ' +
  'json jsonc json5 jsonl ndjson jsonb yaml yml toml ini xml xsd xslt xpath csv tsv parquet avro protobuf proto ' +
  'grpc thrift msgpack cbor bson graphql gql rest restful soap wsdl openapi swagger asyncapi websocket websockets ws ' +
  'wss sse webrtc rtmp hls webhook webhooks rpc ipc ' +
  'utf utf8 utf16 ascii unicode latin1 base64 base32 hex url urls uri uris urn uuid uuids guid ulid nanoid cuid ' +
  'mime gzip brotli deflate png jpg jpeg gif webp avif svg ico pdf mp3 mp4 webm ogg wav ttf otf woff woff2'
).split(' ');

/** General developer vocabulary: ordinary words of the trade, capitalised like any other word. */
export const DEV_WORDS: readonly string[] = (
  'eval evals repl stdlib builtin builtins runtime runtimes compiler transpiler interpreter linker bytecode ' +
  'readonly writeonly readwrite nullable nonnull noop noops todo todos fixme param params arg args kwargs ' +
  'tuple tuples enum enums struct structs bool boolean booleans int ints uint float floats bigint nan ' +
  'async await asynchronous sync mutex mutexes semaphore deadlock deadlocks livelock goroutine coroutine coroutines ' +
  'thunk thunks memo memoize memoized memoization debounce debounced throttle throttled idempotent idempotency ' +
  'refactor refactored refactoring dedupe dedup deduplicate deduplicated deduplication rerank reranker reranking ' +
  'requeue requeued relogin reauth preload prefetch prerender precompute precommit postinstall preinstall ' +
  'allowlist denylist blocklist blacklist whitelist safelist geocode geocoding geocoder geolocation geofence ' +
  'onboarding offboarding uncheck unchecked unstage unstaged unset unmount unmounted unsubscribe untracked unpin ' +
  'datetime timestamp timestamps timezone timezones utc iso8601 epoch unix millis nanos ' +
  'superset subset subclass superclass subdomain subpath subfolder subquery subprocess substring subtree subnet ' +
  'frontend backend fullstack middleware microservice microservices monolith serverless stateless stateful ' +
  'codebase codegen scaffolding boilerplate changelog readme roadmap backlog hotfix bugfix workaround ' +
  'lint linter linting formatter typecheck typechecker typings typedef typedefs polyfill polyfills shim shims ' +
  'config configs conf cfg dotenv env envs dev devs prod staging uat qa sandbox localhost loopback ' +
  'cli gui tui sdk sdks api apis ide ides lsp dap ui ux a11y i18n l10n seo ssr csr ssg isr spa pwa mpa cdn dom vdom ' +
  'crud orm odm dto dao pojo mvc mvvm mvp ddd tdd bdd ci cd cicd pr prs mr mrs lgtm wip rfc adr sla slo sli ' +
  'kpi mttr rps qps tps p50 p95 p99 ttfb lcp cls fcp tti inp ' +
  'cache caches caching cached memcache ttl lru lfu fifo lifo dag bfs dfs btree trie hashmap hashset bitmap bitset ' +
  'payload payloads endpoint endpoints callback callbacks handler handlers listener listeners getter setter ' +
  'serializer deserializer serialize deserialize marshal unmarshal parser lexer tokenizer tokenize tokenized ast ' +
  'regex regexes regexp glob globs wildcard wildcards whitespace newline newlines eol eof crlf lf ' +
  'dropdown navbar sidebar tooltip tooltips checkbox textarea modal modals popover popup toast toasts ' +
  'carousel accordion breadcrumb breadcrumbs paginate pagination paginator placeholder favicon viewport ' +
  'flexbox css3 html5 rem em px vh vw dpi hidpi keyframe keyframes ' +
  'llm llms gpt chatgpt claude copilot codex cursor gemini ollama openai anthropic mistral llama embeddings ' +
  'embedding tokenizer finetune finetuned finetuning rag mcp agentic chatbot prompt prompts ' +
  'bundler bundlers minifier minify minified transpile transpiled treeshake treeshaking sourcemap sourcemaps ' +
  'lockfile lockfiles semver changeset monkeypatch hotreload hmr livereload ' +
  'stacktrace traceback backtrace segfault coredump oom gc heap stack overflow underflow ' +
  'webview iframe iframes canvas webgl webgpu wasm indexeddb localstorage sessionstorage cookie cookies ' +
  'admin admins superuser sysadmin devops sre mlops finops gitops secops ' +
  'ok okay vs etc eg ie btw fyi asap imo iirc afaik tbd tba eta faq misc info temp tmp src dist lib libs bin pkg ' +
  'docs doc spec specs repo repos util utils init impl ctx req res msg msgs err errs idx len num str obj arr ' +
  'elem attr attrs prop props func fn var val vals ptr ref refs buf bufs dir dirs dest src db dbs'
).split(' ');

export const MORE_TECH_WORDS: readonly string[] = [...TOOL_NAMES, ...DEV_WORDS];
