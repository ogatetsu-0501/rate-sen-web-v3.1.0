// 旧R2用の互換入口。通常運用のビルドにはstatic-entry.mjsを使用してください。
export { default } from "./legacy/worker.mjs";
export { PublicationCoordinator } from "./publication/static-publication-coordinator.mjs";
