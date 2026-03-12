import { serve, type Server } from "bun";
import pc from "picocolors";
import { join } from "node:path";

export interface CoolifyServeOptions<T = undefined, R extends string = never> extends Omit<Bun.Serve.Options<T, R>, "fetch"> {
    /**
     * Directory to serve static files from. Defaults to 'dist'.
     */
    staticDir?: string;
    /**
     * Directory for persistent data (e.g., databases). 
     * If provided, the adapter will attempt to set up persistent storage environment variables.
     */
    dataDir?: string;
    /**
     * If true, the adapter will not serve index.html statically, allowing SSR to handle it.
     */
    skipIndexHtml?: boolean;
    /**
     * The fetch handler for your application.
     */
    fetch: Bun.Serve.Options<T, R>["fetch"];
}

/**
 * Enhanced Bun.serve that provides zero-config defaults for Coolify environments.
 */
export function coolifyServe<T = undefined, R extends string = never>(options: CoolifyServeOptions<T, R>) {
    const isProd = process.env.NODE_ENV === "production" || !!process.env.COOLIFY_URL;
    const port = Number(process.env.PORT) || options.port || 3000;
    const hostname = isProd ? "0.0.0.0" : (options.hostname || "localhost");
    const staticDir = options.staticDir || "dist";

    console.log(pc.blue(`🚀 [Coolify Adapter] Starting server on http://${hostname}:${port}`));

    if (isProd) {
        console.log(pc.green(`✅ Production environment detected. Binding to 0.0.0.0 and using PORT=${port}`));

        if (options.dataDir) {
            const dataPath = join(process.cwd(), options.dataDir);
            console.log(pc.yellow(`📦 [Coolify Adapter] Persistent storage requested at: ${pc.bold(options.dataDir)}`));
            console.log(pc.yellow(`👉 ACTION REQUIRED: In Coolify, add a Persistent Storage Volume pointing to: ${pc.bold(dataPath)}`));

            // Auto-configure DB_PATH for common patterns if not already set
            if (!process.env.DB_PATH) {
                process.env.DB_PATH = join(dataPath, 'spoty.db');
                console.log(pc.dim(`   (Setting default DB_PATH to ${process.env.DB_PATH})`));
            }
        }
    }

    return serve({
        ...options,
        port,
        hostname,
        async fetch(req: Request, server: Server<any>) {
            const url = new URL(req.url);

            // 1. Try to serve static files if it's a GET request
            if (req.method === "GET") {
                let path = url.pathname;
                if (path === "/" && options.skipIndexHtml) {
                    // Skip and let the fetch handler handle it (SSR)
                } else {
                    if (path === "/") path = "/index.html";

                    const filePath = join(process.cwd(), staticDir, path);
                    const file = Bun.file(filePath);

                    if (await file.exists()) {
                        return new Response(file);
                    }
                }

                // SPA Fallback: If not an API request and file doesn't exist, serve index.html
                if (!url.pathname.startsWith('/api/') && !options.skipIndexHtml) {
                    const indexFile = Bun.file(join(process.cwd(), staticDir, "index.html"));
                    if (await indexFile.exists()) {
                        return new Response(indexFile);
                    }
                }
            }

            // 2. Fallback to the provided fetch handler
            if (options.fetch) {
                return options.fetch.call(server, req, server);
            }

            return new Response("Not Found", { status: 404 });
        },
    } as any);
}