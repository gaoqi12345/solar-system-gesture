#!/usr/bin/env node
// 本地开发服务器（零依赖）：node tools/serve.mjs [端口]
// 提示：摄像头 API 需要 localhost 或 HTTPS，用本服务器访问即可
import { startServer } from './lib/harness.mjs';

const port = Number(process.argv[2] || process.env.PORT || 8000);
try {
    const server = await startServer(undefined, { port });
    console.log(`静态服务器已启动：${server.url}`);
    console.log('（Ctrl+C 退出；页面内可用 ?debug=1 打开调试信息）');
} catch (error) {
    console.error(`启动失败（端口 ${port} 可能被占用）:`, error.message);
    process.exit(1);
}
