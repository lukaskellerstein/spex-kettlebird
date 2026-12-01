// The entry of `npm start` (contracts/start.md): reads the settings, checks the port,
// listens on it, and only then opens the data file (D5). SIGINT or SIGTERM stops it.

import type { Server } from "node:http";
import { connect } from "node:net";
import type { DataFile } from "./datafile.ts";
import { openDataFile } from "./datafile.ts";
import { createStoreServer } from "./server.ts";
import type { Settings } from "./settings.ts";
import { readSettings } from "./settings.ts";

// How long one connect of the port check may take; no answer by then means free (D5).
const CONNECT_LIMIT_MS = 300;

// True when a TCP connect to host:port succeeds within CONNECT_LIMIT_MS. A connect error
// or a time-out means nothing answers there.
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (inUse: boolean): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(inUse);
    };
    const timer = setTimeout(() => done(false), CONNECT_LIMIT_MS);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

// The port is in use when a program answers on 127.0.0.1 or on ::1 (D5).
async function portInUse(port: number): Promise<boolean> {
  const [ipv4, ipv6] = await Promise.all([answers("127.0.0.1", port), answers("::1", port)]);
  return ipv4 || ipv6;
}

function reportPortInUse(port: number): void {
  console.error(
    `Port ${port} is in use. Stop the program that uses it, or start the store on another port: PORT=${port + 1} npm start`,
  );
  process.exitCode = 1;
}

async function start(): Promise<void> {
  let settings: Settings;
  try {
    settings = readSettings(process.env);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
    return;
  }

  // Stop: close only what is open, the server and every open connection once it exists,
  // the data file once openDataFile has returned, so a stopped store is the one data file
  // (contracts/start.md, Stop). The handlers come before the port check: openDataFile is
  // synchronous, so a SIGINT during the first seed runs stop() after its COMMIT.
  let server: Server | undefined;
  let dataFile: DataFile | undefined;
  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (server !== undefined) {
      server.close();
      server.closeAllConnections();
    }
    dataFile?.close();
    dataFile = undefined;
    console.log("Kettlebird stopped");
    process.exitCode = 0;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  // A port in use ends the start with code 1, before listen and before the data file is
  // touched (D5). After a stop, the start goes no further.
  const inUse = await portInUse(settings.port);
  if (stopped) return;
  if (inUse) {
    reportPortInUse(settings.port);
    return;
  }

  const store = createStoreServer({
    listProducts: () => {
      if (dataFile === undefined) throw new Error("The data file is not open yet.");
      return dataFile.listProducts();
    },
    photosDir: settings.photosDir,
  });
  server = store;

  store.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") reportPortInUse(settings.port);
    else {
      console.error(`The store cannot listen on port ${settings.port}: ${error.message}`);
      process.exitCode = 1;
    }
  });

  // No host: dual stack, so localhost answers on IPv4 and IPv6 (D5).
  store.listen(settings.port, () => {
    if (stopped) return;
    try {
      dataFile = openDataFile(settings.dataFile);
    } catch (error) {
      console.error(`Cannot open the data file ${settings.dataFile}: ${(error as Error).message}`);
      process.exitCode = 1;
      store.close();
      return;
    }
    console.log(`Kettlebird runs at http://localhost:${settings.port}/`);
    console.log(`Data file: ${settings.dataFile}`);
  });
}

await start();
