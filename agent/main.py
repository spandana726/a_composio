"""
AI Product Ops Research Agent - CLI Entry Point

Usage:
    python main.py research --all           # Research all 100 apps
    python main.py research --app Salesforce # Research a single app
    python main.py research --resume        # Resume from last checkpoint
    python main.py verify --sample-size 20  # Verify a sample
    python main.py analyze                  # Generate analytics
    python main.py export --format json     # Export results
"""
import asyncio
import json
import logging
import sys
from pathlib import Path
from datetime import datetime
from rich.console import Console
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn, TimeElapsedColumn
from rich.table import Table
from rich.panel import Panel

# Setup path for local imports
sys.path.insert(0, str(Path(__file__).parent))

from config import OUTPUT_DIR, DATABASE_PATH, LOG_DIR, LOG_LEVEL
from models import AppResearch, AccuracyReport
from app_list import APPS
from storage import ResearchDatabase
from analytics import compute_analytics, export_analytics
from verification import compute_accuracy, generate_verification_summary

console = Console()

# Configure logging
logging.basicConfig(
    level=getattr(logging, LOG_LEVEL, logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(LOG_DIR / f"agent_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"),
        logging.StreamHandler(),
    ]
)
logger = logging.getLogger(__name__)


async def cmd_research(app_name: str = None, all_apps: bool = False, resume: bool = False):
    """Run the research pipeline."""
    db = ResearchDatabase(DATABASE_PATH)
    await db.initialize()
    
    if app_name:
        # Research a single app
        app = next((a for a in APPS if a.name.lower() == app_name.lower()), None)
        if not app:
            console.print(f"[red]App '{app_name}' not found in the list.[/red]")
            return
        
        console.print(f"[cyan]Researching: {app.name}[/cyan]")
        from pipeline import research_single_app
        result = await research_single_app(app, db)
        _print_result(result)
    
    elif all_apps or resume:
        # Research all apps
        apps_to_research = APPS
        
        if resume:
            completed = await db.get_completed_count()
            console.print(f"[cyan]Resuming from checkpoint. {completed} apps already completed.[/cyan]")
        
        console.print(Panel(
            f"[bold cyan]Starting Research Pipeline[/bold cyan]\n"
            f"Apps to research: {len(apps_to_research)}\n"
            f"Model: Gemini 2.5 Flash\n"
            f"Concurrency: 3",
            title="🤖 AI Research Agent",
        ))
        
        from pipeline import research_all_apps
        
        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            BarColumn(),
            TextColumn("[progress.percentage]{task.percentage:>3.0f}%"),
            TimeElapsedColumn(),
            console=console,
        ) as progress:
            task = progress.add_task("Researching apps...", total=len(apps_to_research))
            
            def on_progress(current, total, name, result):
                progress.update(task, advance=1, description=f"Researched: {name}")
            
            results = await research_all_apps(apps_to_research, db, concurrency=3, on_progress=on_progress)
        
        console.print(f"\n[green]✓ Completed research for {len(results)} apps[/green]")
        
        # Export results
        _export_results(results)


async def cmd_verify(sample_size: int = 20):
    """Run verification on a sample."""
    db = ResearchDatabase(DATABASE_PATH)
    await db.initialize()
    
    all_results = await db.get_all_research()
    if not all_results:
        console.print("[red]No research results found. Run 'research --all' first.[/red]")
        return
    
    console.print(f"[cyan]Running verification on {sample_size}-app sample...[/cyan]")
    
    # Select sample (every Nth app for even distribution)
    step = max(1, len(all_results) // sample_size)
    sample = all_results[::step][:sample_size]
    
    from verification import automated_verify, apply_corrections
    
    all_verifications = []
    for app_research in sample:
        verifications = await automated_verify(app_research)
        all_verifications.extend(verifications)
        
        # Apply corrections
        if any(not v.is_correct for v in verifications):
            corrected = apply_corrections(app_research, verifications)
            await db.save_research(corrected)
    
    # Compute accuracy
    report = compute_accuracy(all_verifications)
    summary = generate_verification_summary(report)
    
    # Display results
    console.print(Panel(
        f"[bold]Initial Accuracy:[/bold] {summary['initial_accuracy']}\n"
        f"[bold]After Auto-Verification:[/bold] {summary['after_auto_verification']}\n"
        f"[bold]Final Accuracy:[/bold] {summary['final_accuracy']}\n"
        f"[bold]Improvement:[/bold] {summary['improvement']}\n"
        f"[bold]Fields Checked:[/bold] {summary['fields_checked']}\n"
        f"[bold]Corrections Made:[/bold] {summary['corrections_made']}",
        title="📊 Verification Report",
    ))
    
    # Export
    report_path = OUTPUT_DIR / "verification_report.json"
    with open(report_path, "w") as f:
        f.write(report.model_dump_json(indent=2))
    console.print(f"[green]Report saved to {report_path}[/green]")


async def cmd_analyze():
    """Generate analytics report."""
    db = ResearchDatabase(DATABASE_PATH)
    await db.initialize()
    
    all_results = await db.get_all_research()
    if not all_results:
        console.print("[red]No research results found. Run 'research --all' first.[/red]")
        return
    
    console.print(f"[cyan]Analyzing {len(all_results)} research results...[/cyan]")
    
    report = compute_analytics(all_results)
    
    # Display key findings
    console.print(Panel(report.executive_summary, title="📈 Executive Summary"))
    
    # Auth distribution table
    table = Table(title="Auth Distribution")
    table.add_column("Method", style="cyan")
    table.add_column("Count", justify="right")
    for method, count in sorted(report.auth_distribution.items(), key=lambda x: -x[1]):
        table.add_row(method, str(count))
    console.print(table)
    
    # Export
    analytics_path = OUTPUT_DIR / "analytics_report.json"
    export_analytics(report, str(analytics_path))
    console.print(f"[green]Analytics report saved to {analytics_path}[/green]")


def _export_results(results: list[AppResearch]):
    """Export research results to JSON."""
    output_path = OUTPUT_DIR / "research_results.json"
    data = [r.model_dump() for r in results]
    with open(output_path, "w") as f:
        json.dump(data, f, indent=2, default=str)
    console.print(f"[green]Results exported to {output_path}[/green]")
    
    # Also export as dashboard-ready format
    dashboard_path = OUTPUT_DIR / "case_study_data.json"
    dashboard_data = {
        "results": data,
        "generated_at": datetime.utcnow().isoformat(),
        "total_apps": len(results),
    }
    with open(dashboard_path, "w") as f:
        json.dump(dashboard_data, f, indent=2, default=str)
    console.print(f"[green]Dashboard data exported to {dashboard_path}[/green]")


def _print_result(result: AppResearch):
    """Pretty-print a single research result."""
    console.print(Panel(
        f"[bold]{result.name}[/bold] ({result.category})\n"
        f"[dim]{result.description}[/dim]\n\n"
        f"Auth: {', '.join(a.value for a in result.auth_methods)}\n"
        f"Access: {result.access_model.value}\n"
        f"API: {result.api_type.value} ({result.api_breadth.value})\n"
        f"MCP: {'✅' if result.mcp_available else '❌'} {result.mcp_details}\n"
        f"Buildability: {result.buildability.value}\n"
        f"Blocker: {result.main_blocker or 'None'}\n"
        f"Confidence: {result.confidence_score}%\n"
        f"Docs: {result.docs_url}",
        title=f"📋 Research Result: {result.name}",
    ))


# --- CLI Entry ---

def main():
    """CLI entry point."""
    import argparse
    
    parser = argparse.ArgumentParser(description="AI Product Ops Research Agent")
    subparsers = parser.add_subparsers(dest="command")
    
    # research command
    research_parser = subparsers.add_parser("research", help="Run research pipeline")
    research_parser.add_argument("--all", action="store_true", help="Research all 100 apps")
    research_parser.add_argument("--app", type=str, help="Research a specific app by name")
    research_parser.add_argument("--resume", action="store_true", help="Resume from checkpoint")
    
    # verify command
    verify_parser = subparsers.add_parser("verify", help="Run verification")
    verify_parser.add_argument("--sample-size", type=int, default=20, help="Number of apps to verify")
    
    # analyze command
    subparsers.add_parser("analyze", help="Generate analytics report")
    
    # export command
    export_parser = subparsers.add_parser("export", help="Export results")
    export_parser.add_argument("--format", choices=["json", "csv"], default="json")
    
    args = parser.parse_args()
    
    if args.command == "research":
        asyncio.run(cmd_research(app_name=args.app, all_apps=args.all, resume=args.resume))
    elif args.command == "verify":
        asyncio.run(cmd_verify(sample_size=args.sample_size))
    elif args.command == "analyze":
        asyncio.run(cmd_analyze())
    elif args.command == "export":
        # Quick export of existing results
        db = ResearchDatabase(DATABASE_PATH)
        asyncio.run(db.initialize())
        results = asyncio.run(db.get_all_research())
        _export_results(results)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
