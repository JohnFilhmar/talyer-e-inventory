export const LOG_LEVELS = ['silent', 'error', 'warn', 'info', 'debug'];

const FLAGS = {
  '--file': 'value',
  '--target': 'value',
  '--log-level': 'value',
  '--test': 'switch',
  '--confirm': 'switch',
  '--help': 'switch',
};

const SYSTEM_DATABASES = new Set(['admin', 'local', 'config']);

/**
 * Parse the importer's command line.
 *
 * Accepts `--flag value` and `--flag=value`. Unknown flags are an error rather
 * than ignored, so a typo such as `--tset` cannot turn a rehearsal into a write.
 *
 * @param argv - Arguments after the script path (`process.argv.slice(2)`).
 * @returns The parsed options. `logLevel` defaults to `info`.
 * @throws {Error} On an unknown flag, a value flag with no value, an invalid
 *   log level, a missing `--file`/`--target`, or a write run without `--confirm`.
 */
export const parseArgs = (argv) => {
  const options = { test: false, confirm: false, help: false, logLevel: 'info' };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split(/=(.*)/s, 2);
    const kind = FLAGS[flag];
    if (!kind) throw new Error(`Unknown argument: ${flag}`);
    if (kind === 'switch') {
      if (inline !== undefined) throw new Error(`${flag} takes no value`);
      options[flag.slice(2)] = true;
      continue;
    }
    const value = inline ?? argv[(i += 1)];
    if (value === undefined || value === '' || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    if (flag === '--file') options.file = value;
    if (flag === '--target') options.target = value;
    if (flag === '--log-level') options.logLevel = value;
  }
  if (options.help) return options;
  if (!LOG_LEVELS.includes(options.logLevel)) {
    throw new Error(`--log-level must be one of ${LOG_LEVELS.join(', ')}`);
  }
  if (!options.file) throw new Error('--file is required');
  if (!options.target) throw new Error('--target is required');
  if (!options.test && !options.confirm) {
    throw new Error('Refusing to write without --confirm. Run with --test first to rehearse the import.');
  }
  if (options.test && options.confirm) throw new Error('--test and --confirm are mutually exclusive');
  return options;
};

/**
 * Resolve and validate `--target` as a direct MongoDB connection string.
 *
 * `env:NAME` reads the URI from that environment variable, which keeps the
 * password out of shell history and the process list. The URI must name an
 * application database, and a single-host `mongodb://` URI must set
 * `directConnection=true`: production is a one-node replica set whose member
 * advertises its container hostname, so without it the driver tries to reach
 * that hostname and an SSH-tunnelled connection hangs until it times out.
 *
 * @param target - The `--target` value: a URI, or `env:NAME`.
 * @param env - Environment to read `env:` targets from.
 * @returns `uri` to connect with, plus `database` and a credential-free `label` for logs.
 * @throws {Error} When the variable is unset or the URI fails any rule above.
 */
export const resolveTarget = (target, env = process.env) => {
  let uri = target;
  if (target.startsWith('env:')) {
    uri = env[target.slice(4)];
    if (!uri) throw new Error(`--target ${target}: environment variable is not set`);
  }
  const match = /^(mongodb(?:\+srv)?):\/\/(?:[^@/]*@)?([^/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?$/.exec(uri);
  if (!match) throw new Error('--target must be a mongodb:// or mongodb+srv:// connection string');

  const [, scheme, hosts, rawDatabase = '', query = ''] = match;
  const database = decodeURIComponent(rawDatabase);
  if (!database) throw new Error('--target must name the database, e.g. mongodb://host:27017/talyer-e-inventory');
  if (SYSTEM_DATABASES.has(database)) throw new Error(`--target names the system database "${database}"`);

  const params = new URLSearchParams(query);
  const direct = (params.get('directConnection') ?? '').toLowerCase() === 'true';
  if (scheme === 'mongodb' && !hosts.includes(',') && !direct) {
    throw new Error('--target with a single host must set directConnection=true (connect to that server only)');
  }
  return { uri, database, label: `${scheme}://${hosts}/${database}` };
};

/**
 * Build a console logger that drops messages below `level`.
 *
 * Operator scripts in this repo write plain lines for a human at a terminal,
 * not pino JSON (see CLAUDE.md, Logging).
 *
 * @param level - One of {@link LOG_LEVELS}; `silent` drops everything.
 * @param sink - Where lines go; tests pass a collector.
 * @returns `{ error, warn, info, debug }`, each taking a message string.
 */
export const makeLogger = (level, sink = console) => {
  const rank = LOG_LEVELS.indexOf(level);
  const at = (name, write) => (message) => {
    if (LOG_LEVELS.indexOf(name) <= rank) write(`[${name}] ${message}`);
  };
  return {
    error: at('error', (line) => sink.error(line)),
    warn: at('warn', (line) => sink.warn(line)),
    info: at('info', (line) => sink.log(line)),
    debug: at('debug', (line) => sink.log(line)),
  };
};
