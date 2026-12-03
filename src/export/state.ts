export type Stage =
    | 'idle'
    | 'preparing'
    | 'chapters'
    | 'images'
    | 'packaging'
    | 'completed'
    | 'cancelled'
    | 'failed';
export type State = { stage: Stage; message: string; warning?: string };

export type ExportView = {
    stage: Stage | 'cancelling';
    running: boolean;
    disabled: boolean;
    done: number;
    total: number;
    message: string;
    warning: string;
};
