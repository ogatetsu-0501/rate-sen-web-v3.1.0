// 初回R2移行が完了した後の専用入口。旧APIの実装を読み込みません。
export { default } from "./static-worker.mjs";
export { PublicationCoordinator } from "./publication/static-publication-coordinator.mjs";
