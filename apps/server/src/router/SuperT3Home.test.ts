import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import { workerInstructions as channelBlock } from "../channels/instructions.ts";
import { slackChannel } from "../channels/slack/SlackChannel.ts";
import { DEFAULT_WORKER_MD } from "./defaults.ts";
import * as SuperT3Home from "./SuperT3Home.ts";

describe("SuperT3Home", () => {
  it.effect("seeds what is missing, keeps what the user wrote, and upper-cases old names", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-super-home-" });
      const dir = path.join(baseDir, "super-t3");
      yield* fs.makeDirectory(dir, { recursive: true });
      yield* fs.writeFileString(path.join(dir, "router.md"), "# My router\n");

      const home = yield* SuperT3Home.SuperT3Home.pipe(
        Effect.provide(
          SuperT3Home.layer.pipe(Layer.provide(ServerConfig.layerTest(baseDir, baseDir))),
        ),
      );
      const names = yield* fs.readDirectory(dir);
      assert.includeMembers(names, ["ROUTER.md", "WORKER.md", "SLACK.md", "config.json", "router"]);
      assert.notInclude(names, "router.md");
      assert.strictEqual(yield* home.routerInstructions, "# My router\n");
      assert.strictEqual(yield* home.workerInstructions, DEFAULT_WORKER_MD);
      assert.deepStrictEqual(yield* home.config, SuperT3Home.DEFAULT_CONFIG);

      const slackDefault = channelBlock("slack", slackChannel.instructions);
      assert.strictEqual(yield* home.channelInstructions("slack"), slackDefault);
      assert.isUndefined(yield* home.channelInstructions("teams"));

      // An edit applies on the next read; an empty WORKER.md adds nothing, an empty SLACK.md
      // falls back to the default.
      yield* fs.writeFileString(path.join(dir, "WORKER.md"), "  \n");
      assert.isUndefined(yield* home.workerInstructions);
      yield* fs.writeFileString(path.join(dir, "SLACK.md"), "# My Slack\n");
      assert.strictEqual(yield* home.channelInstructions("slack"), "# My Slack\n");
      yield* fs.writeFileString(path.join(dir, "SLACK.md"), "");
      assert.strictEqual(yield* home.channelInstructions("slack"), slackDefault);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("gives files the user never edited the new defaults, and keeps edited ones", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-super-home-" });
      const dir = path.join(baseDir, "super-t3");
      const copies = path.join(dir, ".defaults");
      yield* fs.makeDirectory(copies, { recursive: true });
      const write = (name: string, text: string) => fs.writeFileString(path.join(dir, name), text);
      const writeCopy = (name: string, text: string) =>
        fs.writeFileString(path.join(copies, name), text);
      const readBack = (name: string) => fs.readFileString(path.join(dir, name));
      const exists = (name: string) => fs.exists(path.join(copies, name));
      const start = SuperT3Home.SuperT3Home.pipe(
        Effect.provide(
          SuperT3Home.layer.pipe(Layer.provide(ServerConfig.layerTest(baseDir, baseDir))),
        ),
      );
      const slackDefault = channelBlock("slack", slackChannel.instructions);

      // Unedited since T3 gave it an older default: takes the new one.
      yield* write("WORKER.md", "# Old worker default\n");
      yield* writeCopy("WORKER.md", "# Old worker default\n");
      // Edited after an older default: kept.
      yield* write("ROUTER.md", "# My router\n");
      yield* writeCopy("ROUTER.md", "# Old router default\n");
      // A home from before the copies, edited: kept, and still unknown.
      yield* write("SLACK.md", "# My Slack\n");
      yield* start;
      assert.strictEqual(yield* readBack("WORKER.md"), DEFAULT_WORKER_MD);
      assert.strictEqual(yield* readBack("ROUTER.md"), "# My router\n");
      assert.strictEqual(yield* readBack("SLACK.md"), "# My Slack\n");
      assert.isFalse(yield* exists("SLACK.md"));

      // A home from before the copies that holds the default: tracked from now on.
      yield* write("SLACK.md", slackDefault);
      yield* start;
      assert.strictEqual(yield* fs.readFileString(path.join(copies, "SLACK.md")), slackDefault);

      // Edited again later: the next start keeps it.
      yield* write("WORKER.md", "# My worker\n");
      yield* start;
      assert.strictEqual(yield* readBack("WORKER.md"), "# My worker\n");
      assert.strictEqual(yield* readBack("ROUTER.md"), "# My router\n");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
