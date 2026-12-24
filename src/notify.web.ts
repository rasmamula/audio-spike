/** Web is only used to check the screen; the log already shows when a notice would appear. */
export const allowNotices = async (): Promise<boolean> => false;
export const notice = async (_title: string, _body: string): Promise<void> => {};
