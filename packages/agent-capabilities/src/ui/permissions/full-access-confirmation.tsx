import { Button } from '@pi-meme/ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pi-meme/ui/components/ui/dialog'

export function FullAccessConfirmation({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>启用「完全权限」？</DialogTitle>
          <DialogDescription>
            将关闭 OS
            沙箱并默认直接执行操作（跳过默认审批），允许修改当前系统用户有权修改的文件，并加载已授权的同进程外部代码插件。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 rounded-xl border border-[color-mix(in_srgb,var(--warning)_32%,transparent)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] p-3 text-xs leading-relaxed text-foreground">
          <p>
            <strong className="font-medium">仍强制生效：</strong>显式拒绝/询问规则、非 shell
            文件工具对应用配置、凭据与权限存储的硬保护，以及浏览器文件上传的单次确认。
          </p>
          <p className="text-muted-foreground">
            <strong className="font-medium text-foreground">诚实边界：</strong>
            关闭沙箱后，终端（shell）命令的极端毁灭动作与私有路径拦截仅为静态尽力防护（best-effort），无法阻止脚本落盘、编码命令或符号链接绕过。
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false)
              onConfirm()
            }}
          >
            启用完全权限
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
