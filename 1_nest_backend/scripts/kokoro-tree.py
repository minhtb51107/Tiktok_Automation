"""Observe the launcher and its owned Windows process tree. No control of the worker."""
import os, sys, time, pathlib, json
import psutil
from kokoro_memory import memory_sample

def run():
    pid=int(sys.argv[1])
    owner=psutil.Process(pid)
    if owner.create_time()!=float(sys.argv[2]):
        raise RuntimeError('PROCESS_ID_CHANGED')
    child=getattr(run,'child',None)
    with pathlib.Path(sys.argv[3]).open('x',encoding='utf8') as out:
        while (child is None or child.poll() is None) and owner.is_running():
            sample=memory_sample()
            workers=[]
            for p in [owner]+owner.children(recursive=True):
                if p.pid==os.getpid():continue
                try:
                    with p.oneshot():
                        stat=p.memory_info()
                        workers.append(dict(pid=p.pid,parent=p.ppid(),name=p.name(),started=p.create_time(),
                            rss=round(stat.rss/1048576,1),private=round(stat.private/1048576,1),faults=stat.num_page_faults))
                except psutil.NoSuchProcess:continue
            sample['workers']=workers
            sample['treeRss']=round(sum(w['rss'] for w in workers),1)
            sample['treePrivate']=round(sum(w['private'] for w in workers),1)
            sample['treeFaults']=sum(w['faults'] for w in workers)
            sample['nonTreeUsedApprox']=round(psutil.virtual_memory().total/1048576-sample['availableMiB']-sample['treeRss']-sample['rssMiB'],1)
            out.write(json.dumps(sample)+'\n')
            out.flush()
            time.sleep(2)

if __name__=='__main__':
    if sys.argv[1]=='run':
        import subprocess
        args=sys.argv[3:]
        with subprocess.Popen(args) as proc:
            try:
                root=psutil.Process(proc.pid)
                sys.argv=[sys.argv[0],str(proc.pid),str(root.create_time()),sys.argv[2]]
                run.child=proc
                run()
            except psutil.NoSuchProcess:pass
            sys.exit(proc.wait())
    else:
        run()
