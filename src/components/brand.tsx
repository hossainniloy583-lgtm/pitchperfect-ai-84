import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import roverLogo from "@/assets/rover-logo.png.asset.json";

export function Logo({ className }: { className?: string }) {
  return (
    <img
      src={roverLogo.url}
      alt="Rover"
      className={cn("h-10 w-auto shrink-0 object-contain", className)}
    />
  );
}

export function Wordmark({ to = "/", className }: { to?: string; className?: string }) {
  return (
    <Link to={to} className={cn("flex items-center", className)} aria-label="Rover home">
      <img src={roverLogo.url} alt="Rover" className="h-12 w-auto object-contain" />
    </Link>
  );
}
