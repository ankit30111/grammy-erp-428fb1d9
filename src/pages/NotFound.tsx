import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/meter";

const NotFound = () => {
  const { pathname } = useLocation();
  useEffect(() => { document.title = "Page not found | Grammy ERP"; }, []);
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <EmptyState title={<span className="text-lg">This page does not exist</span>} hint={<span className="break-all">There is nothing at {pathname}. The link may be old or typed wrong.</span>}
        action={<Button asChild><Link to="/dashboard">Go to the dashboard</Link></Button>} />
    </div>
  );
};

export default NotFound;
