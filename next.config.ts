import type { NextConfig } from "next";

// The local demo still runs through Vinext. Native Next is a separate build
// target so the two frameworks do not reuse each other's generated files.
const isNativeNext =
  process.env.COURSEMENTOR_NATIVE_NEXT === "1" || process.env.VERCEL === "1";

const runtimeExclusions = [
  "./local-rag/.data/**/*",
  "./local-rag/.cache/**/*",
  "./outputs/**/*",
  "./docs/**/*",
  "./work/**/*",
  "./.sites-runtime/**/*",
  "./.wrangler/**/*",
  "./.dev.vars*",
  "./.env*",
  // Vercel runs Linux x64; retain its CPU binding and shared library only.
  "./**/node_modules/onnxruntime-node/bin/napi-v6/darwin/**/*",
  "./**/node_modules/onnxruntime-node/bin/napi-v6/win32/**/*",
  "./**/node_modules/onnxruntime-node/bin/napi-v6/linux/arm64/**/*",
  "./**/node_modules/onnxruntime-node/bin/napi-v6/linux/x64/*cuda*",
  "./**/node_modules/onnxruntime-node/bin/napi-v6/linux/x64/*tensorrt*",
  // Embeddings use onnxruntime-node on the CPU, never the browser WASM path.
  "./**/node_modules/onnxruntime-web/dist/*.wasm",
  "./**/node_modules/onnxruntime-web/dist/*.wasm.map",
];

const nextConfig: NextConfig = isNativeNext
  ? {
      distDir: ".next-vercel",
      agentRules: false,
      async redirects() { return [{ source: '/', destination: '/student', permanent: false }]; },
      typescript: { tsconfigPath: "tsconfig.vercel.json" },
      serverExternalPackages: [
        "@huggingface/transformers",
        "onnxruntime-node",
        "sharp",
        "vectra",
      ],
      webpack(config, { isServer }) {
        if (isServer) {
          // Both the local service and Next install these packages. Resolve the
          // hosted externals from the app root instead of bundling native code
          // from local-rag/node_modules when the two installations differ.
          config.externals.unshift(({ request }: { request?: string }, callback: (error?: Error | null, result?: string) => void) => {
            if (request && ['@huggingface/transformers', 'vectra', 'onnxruntime-node', 'sharp'].includes(request)) return callback(null, `commonjs ${request}`);
            callback();
          });
        }
        return config;
      },
      outputFileTracingExcludes: {
        "/*": runtimeExclusions,
        "next-server": runtimeExclusions,
      },
      outputFileTracingIncludes: {
        "/api/**": [
          "./node_modules/vectra/node_modules/uuid/**/*",
          "./node_modules/onnxruntime-node/package.json",
          "./node_modules/onnxruntime-node/dist/**/*",
          "./node_modules/onnxruntime-common/package.json",
          "./node_modules/onnxruntime-common/dist/**/*",
          "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/onnxruntime_binding.node",
          "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/libonnxruntime.so.1",
        ],
      },
    }
  : {};

export default nextConfig;
