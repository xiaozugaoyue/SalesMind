"""后台定时任务：每小时检查一次，将长期无跟进记录的私海客户自动转入公海。

实现方式：FastAPI lifespan 启动时拉起一个守护线程，按固定间隔调用
customers.run_auto_flow()。单进程 systemd 部署下足够可靠，且零新增依赖。
"""

import time
import threading

from backend.api import customers

CHECK_INTERVAL_SECONDS = 3600  # 每 1 小时检查一次
_started = False


def _auto_flow_once() -> None:
    """执行一次自动流转，异常吞掉避免拖垮调度线程。"""
    try:
        moved = customers.run_auto_flow()
        if moved:
            print(f"[scheduler] 自动将 {moved} 个长期无跟进的私海客户转入公海")
    except Exception as e:  # 调度线程内异常不能让进程挂掉
        print(f"[scheduler] auto-flow 执行出错: {e}")


def start_scheduler() -> None:
    """在 FastAPI lifespan 启动阶段调用，启动守护线程（幂等）。"""
    global _started
    if _started:
        return
    _started = True

    def _loop() -> None:
        # 首次运行前先等一个周期，避免部署即触发大规模转移
        while True:
            time.sleep(CHECK_INTERVAL_SECONDS)
            _auto_flow_once()

    t = threading.Thread(target=_loop, name="auto-flow-scheduler", daemon=True)
    t.start()
    print(f"[scheduler] 自动流转调度器已启动（每 {CHECK_INTERVAL_SECONDS} 秒检查一次）")
